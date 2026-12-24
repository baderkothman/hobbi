import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type {
  ActivitySearchPage,
  ActivitySearchQuery,
  ActivitySummary,
  ClubSearchPage,
  ClubSearchQuery,
  ClubView,
  RecommendationList,
} from '@hobbi/validation';
import { Cursors } from '../../common/pagination/cursor.js';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import type { Principal } from '../auth/principal.js';
import { MediaService } from '../media/media.service.js';
import { toPrefixQuery } from './search-query.js';

const DEFAULT_RADIUS_KM = 25;
/** Recommendations: "nearby" means within this distance of the explorer's profile location. */
const NEARBY_KM = 25;
const EARTH_RADIUS_M = 6_371_000;

interface Point {
  lat: number;
  lng: number;
}

interface SummaryRow extends Record<string, unknown> {
  id: string;
  title: string;
  price_minor: number | null;
  currency: string | null;
  cover_media_id: string | null;
  category_id: string;
  category_slug: string;
  category_name: string;
  category_parent_id: string | null;
  category_sort_order: number;
  club_id: string;
  club_slug: string;
  club_name: string;
  session_id: string;
  starts_at_ms: number;
  ends_at_ms: number;
  starts_at_text: string;
  timezone: string;
  seats: number;
  city: string | null;
  country_code: string | null;
  lat: string | null;
  lng: string | null;
  distance_m: number | null;
}

interface ClubRow extends Record<string, unknown> {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  logo_media_id: string | null;
  cover_media_id: string | null;
  verified: boolean;
  created_at_ms: number;
}

/** Great-circle distance in metres from `point` to the row's `lat`/`lng` columns. */
function distanceSql(point: Point, lat: SQL, lng: SQL): SQL {
  return sql`(${EARTH_RADIUS_M} * 2 * asin(sqrt(
    power(sin(radians(${lat}::float8 - ${point.lat}::float8) / 2), 2)
    + cos(radians(${point.lat}::float8)) * cos(radians(${lat}::float8)) * power(sin(radians(${lng}::float8 - ${point.lng}::float8) / 2), 2)
  )))`;
}

/** Index-friendly bounding box around `point`, refined by the exact distance. */
function withinSql(point: Point, radiusKm: number, lat: SQL, lng: SQL): SQL {
  const dLat = radiusKm / 111.32;
  const cosLat = Math.cos((point.lat * Math.PI) / 180);
  const box =
    cosLat > 0.01
      ? sql`${lat} BETWEEN ${point.lat - dLat} AND ${point.lat + dLat} AND ${lng} BETWEEN ${point.lng - dLat / cosLat} AND ${point.lng + dLat / cosLat}`
      : sql`${lat} BETWEEN ${point.lat - dLat} AND ${point.lat + dLat}`;
  return sql`(${box} AND ${distanceSql(point, lat, lng)} <= ${radiusKm * 1000})`;
}

const list = (ids: readonly string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);

/** Categories and their direct children: choosing "Sports" includes "Climbing". */
const categoryFilter = (ids: readonly string[]) =>
  sql`a.category_id IN (SELECT k.id FROM categories k WHERE k.id IN (${list(ids)}) OR k.parent_id IN (${list(ids)}))`;

@Injectable()
export class DiscoveryService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly media: MediaService,
    private readonly cursors: Cursors,
  ) {}

  /**
   * Public activity search (BR-DSC-1..4): published activities of active, verified clubs with an
   * upcoming scheduled session, each shown with its next matching session.
   */
  async searchActivities(query: ActivitySearchQuery): Promise<ActivitySearchPage> {
    const { cursor, limit, ...filters } = query;
    const scope = { ...filters, categoryId: filters.categoryId ? [...filters.categoryId].sort() : undefined };
    const now = Date.now();
    const from = new Date(Math.max(now, query.from ? Date.parse(query.from) : now));
    const point = query.lat !== undefined && query.lng !== undefined ? { lat: query.lat, lng: query.lng } : null;

    const sessionFilters: SQL[] = [sql`s.starts_at >= ${from.toISOString()}::timestamptz`];
    if (query.to) sessionFilters.push(sql`s.starts_at < ${query.to}::timestamptz`);
    if (query.hasAvailability) sessionFilters.push(sql`s.reserved_count < s.capacity`);

    const filtersSql: SQL[] = [];
    if (query.q !== undefined) {
      const tsquery = toPrefixQuery(query.q);
      if (!tsquery) return { data: [], page: { hasMore: false, nextCursor: null } };
      filtersSql.push(sql`a.search_vector @@ to_tsquery('simple', ${tsquery})`);
    }
    if (query.categoryId?.length) filtersSql.push(categoryFilter(query.categoryId));
    if (query.clubId) filtersSql.push(sql`a.club_id = ${query.clubId}::uuid`);
    if (query.priceMax !== undefined) filtersSql.push(sql`a.currency = ${query.currency} AND a.price_minor <= ${query.priceMax}`);
    if (query.free === true) filtersSql.push(sql`a.price_minor = 0`);
    if (query.free === false) filtersSql.push(sql`a.price_minor > 0`);
    // Near a point: the next session *at a venue in range*, so a later nearby session still counts.
    if (point) sessionFilters.push(withinSql(point, query.radiusKm ?? DEFAULT_RADIUS_KM, sql`sl.lat`, sql`sl.lng`));

    const byDistance = query.sort === 'distance' && point !== null;
    if (cursor) {
      if (byDistance) {
        const after = this.cursors.decode<{ d: number; id: string }>(cursor, scope);
        filtersSql.push(sql`(${distanceSql(point, sql`n.lat`, sql`n.lng`)}, a.id) > (${after.d}::float8, ${after.id}::uuid)`);
      } else {
        const after = this.cursors.decode<{ at: string; id: string }>(cursor, scope);
        filtersSql.push(sql`(n.starts_at, a.id) > (${after.at}::timestamptz, ${after.id}::uuid)`);
      }
    }
    const orderBy = byDistance ? sql`distance_m, a.id` : sql`n.starts_at, a.id`;
    const rows = await this.summaryRows({ sessionFilters, filters: filtersSql, point, orderBy, limit: limit + 1 });

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const nextCursor =
      hasMore && last
        ? this.cursors.encode(byDistance ? { d: last.distance_m!, id: last.id } : { at: last.starts_at_text, id: last.id }, scope)
        : null;
    return { data: await this.toSummaries(page), page: { hasMore, nextCursor } };
  }

  /**
   * Explorer recommendations (BR-DSC-5), deterministic and explainable: upcoming activities with
   * free seats that the explorer has not booked, ranked by matching their interests, then clubs
   * they follow (not muted), then being near their profile location, then categories they booked
   * before, then popularity (seats requested in 30 days), then starting soonest.
   */
  async recommend(user: Principal, limit: number): Promise<RecommendationList> {
    const profile = await this.db.execute<{ lat: string | null; lng: string | null }>(
      sql`SELECT lat, lng FROM user_profiles WHERE user_id = ${user.id}::uuid`,
    );
    const interests = await this.db.execute<{ category_id: string }>(
      sql`SELECT category_id FROM user_interests WHERE user_id = ${user.id}::uuid`,
    );
    const ids = interests.rows.map((r) => r.category_id);
    // Booking history: categories of activities the explorer was approved for before.
    const history = await this.db.execute<{ category_id: string }>(sql`
      SELECT DISTINCT a.category_id FROM bookings b
      JOIN activity_sessions s ON s.id = b.session_id JOIN activities a ON a.id = s.activity_id
      WHERE b.explorer_id = ${user.id}::uuid AND b.status = 'approved'`);
    const booked = history.rows.map((r) => r.category_id);
    const home = profile.rows[0]?.lat != null && profile.rows[0]?.lng != null ? { lat: Number(profile.rows[0].lat), lng: Number(profile.rows[0].lng) } : null;

    // Rank terms only when they apply: a bare `ORDER BY 0` would mean "output column 0".
    const ranks: SQL[] = [];
    if (ids.length) ranks.push(sql`(CASE WHEN ${categoryFilter(ids)} THEN 0 ELSE 1 END)`);
    // Clubs the explorer follows and has not muted (M7).
    ranks.push(sql`(CASE WHEN EXISTS (SELECT 1 FROM club_follows cf WHERE cf.user_id = ${user.id}::uuid AND cf.club_id = a.club_id AND NOT cf.muted) THEN 0 ELSE 1 END)`);
    if (home) ranks.push(sql`(CASE WHEN ${withinSql(home, NEARBY_KM, sql`n.lat`, sql`n.lng`)} THEN 0 ELSE 1 END)`);
    if (booked.length) ranks.push(sql`(CASE WHEN ${categoryFilter(booked)} THEN 0 ELSE 1 END)`);
    // Popularity: seats requested in the last 30 days, most first.
    ranks.push(sql`(SELECT count(*) FROM bookings pb JOIN activity_sessions ps ON ps.id = pb.session_id
                     WHERE ps.activity_id = a.id AND pb.status IN ('pending', 'approved') AND pb.created_at > now() - interval '30 days') DESC`);
    const rows = await this.summaryRows({
      sessionFilters: [sql`s.starts_at > now()`, sql`s.reserved_count < s.capacity`],
      // Nothing the explorer already holds a seat for.
      filters: [
        sql`NOT EXISTS (SELECT 1 FROM bookings hb JOIN activity_sessions hs ON hs.id = hb.session_id
                         WHERE hs.activity_id = a.id AND hb.explorer_id = ${user.id}::uuid
                           AND hb.status IN ('pending', 'approved') AND hs.starts_at > now())`,
      ],
      point: home,
      orderBy: sql.join([...ranks, sql`n.starts_at, a.id`], sql`, `),
      limit,
    });
    return { data: await this.toSummaries(rows) };
  }

  /** Public club directory: active clubs, by name. Category means "has published activities in it". */
  async searchClubs(query: ClubSearchQuery): Promise<ClubSearchPage> {
    const { cursor, limit, ...filters } = query;
    const scope = { ...filters, categoryId: filters.categoryId ? [...filters.categoryId].sort() : undefined };
    const conditions: SQL[] = [sql`c.deleted_at IS NULL`, sql`c.status = 'active'`];
    if (query.verifiedOnly) conditions.push(sql`c.verification_status = 'verified'`);
    if (query.q !== undefined) {
      const tsquery = toPrefixQuery(query.q);
      if (!tsquery) return { data: [], page: { hasMore: false, nextCursor: null } };
      conditions.push(sql`c.search_vector @@ to_tsquery('simple', ${tsquery})`);
    }
    if (query.categoryId?.length) {
      conditions.push(sql`EXISTS (SELECT 1 FROM activities a WHERE a.club_id = c.id AND a.status = 'published' AND ${categoryFilter(query.categoryId)})`);
    }
    if (query.lat !== undefined && query.lng !== undefined) {
      const near = withinSql({ lat: query.lat, lng: query.lng }, query.radiusKm ?? DEFAULT_RADIUS_KM, sql`l.lat`, sql`l.lng`);
      conditions.push(sql`EXISTS (SELECT 1 FROM club_locations l WHERE l.club_id = c.id AND l.archived_at IS NULL AND ${near})`);
    }
    if (cursor) {
      const after = this.cursors.decode<{ name: string; id: string }>(cursor, scope);
      conditions.push(sql`(c.name, c.id) > (${after.name}, ${after.id}::uuid)`);
    }
    const result = await this.db.execute<ClubRow>(sql`
      SELECT c.id, c.slug, c.name, c.description, c.contact_email, c.contact_phone, c.website,
             c.logo_media_id, c.cover_media_id, c.verification_status = 'verified' AS verified,
             (extract(epoch FROM c.created_at) * 1000)::float8 AS created_at_ms
      FROM clubs c
      WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY c.name, c.id
      LIMIT ${limit + 1}`);
    const hasMore = result.rows.length > limit;
    const page = result.rows.slice(0, limit);
    const last = page.at(-1);
    const images = await this.media.publicImages(page.flatMap((c) => [c.logo_media_id, c.cover_media_id]));
    const data: ClubView[] = page.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description,
      contactEmail: c.contact_email,
      contactPhone: c.contact_phone,
      website: c.website,
      logo: (c.logo_media_id && images.get(c.logo_media_id)) || null,
      cover: (c.cover_media_id && images.get(c.cover_media_id)) || null,
      verified: c.verified,
      createdAt: new Date(c.created_at_ms).toISOString(),
      viewer: null,
    }));
    return { data, page: { hasMore, nextCursor: hasMore && last ? this.cursors.encode({ name: last.name, id: last.id }, scope) : null } };
  }

  /**
   * One query for a page of summaries: each discoverable activity joined (LATERAL) to its first
   * session matching `sessionFilters` (which may use that session's venue as `sl`), so activities
   * without one drop out.
   */
  private async summaryRows(options: { sessionFilters: SQL[]; filters: SQL[]; point: Point | null; orderBy: SQL; limit: number }): Promise<SummaryRow[]> {
    const distance = options.point ? sql`CASE WHEN n.lat IS NULL THEN NULL ELSE ${distanceSql(options.point, sql`n.lat`, sql`n.lng`)} END` : sql`NULL::float8`;
    const where = [sql`a.status = 'published'`, ...options.filters];
    const result = await this.db.execute<SummaryRow>(sql`
      SELECT a.id, a.title, a.price_minor, a.currency, a.cover_media_id,
             k.id AS category_id, k.slug AS category_slug, k.name AS category_name,
             k.parent_id AS category_parent_id, k.sort_order AS category_sort_order,
             c.id AS club_id, c.slug AS club_slug, c.name AS club_name,
             n.id AS session_id, n.starts_at::text AS starts_at_text,
             (extract(epoch FROM n.starts_at) * 1000)::float8 AS starts_at_ms,
             (extract(epoch FROM n.ends_at) * 1000)::float8 AS ends_at_ms,
             n.timezone, n.capacity - n.reserved_count AS seats,
             n.city, n.country_code, n.lat, n.lng,
             ${distance}::float8 AS distance_m
      FROM activities a
      JOIN clubs c ON c.id = a.club_id AND c.deleted_at IS NULL AND c.status = 'active' AND c.verification_status = 'verified'
      JOIN categories k ON k.id = a.category_id
      JOIN LATERAL (
        SELECT s.id, s.starts_at, s.ends_at, s.timezone, s.capacity, s.reserved_count,
               sl.city, sl.country_code, sl.lat, sl.lng
        FROM activity_sessions s
        LEFT JOIN club_locations sl ON sl.id = coalesce(s.location_id, a.location_id)
        WHERE s.activity_id = a.id AND s.status = 'scheduled' AND ${sql.join(options.sessionFilters, sql` AND `)}
        ORDER BY s.starts_at, s.id
        LIMIT 1
      ) n ON true
      WHERE ${sql.join(where, sql` AND `)}
      ORDER BY ${options.orderBy}
      LIMIT ${options.limit}`);
    return result.rows;
  }

  private async toSummaries(rows: SummaryRow[]): Promise<ActivitySummary[]> {
    const covers = await this.media.publicImages(rows.map((r) => r.cover_media_id));
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      category: { id: r.category_id, slug: r.category_slug, name: r.category_name, parentId: r.category_parent_id, sortOrder: r.category_sort_order },
      club: { id: r.club_id, slug: r.club_slug, name: r.club_name, verified: true },
      price: r.price_minor !== null && r.currency ? { amountMinor: r.price_minor, currency: r.currency } : null,
      cover: (r.cover_media_id && covers.get(r.cover_media_id)) || null,
      location:
        r.city && r.country_code && r.lat !== null && r.lng !== null
          ? { city: r.city, countryCode: r.country_code, location: { lat: Number(r.lat), lng: Number(r.lng) } }
          : null,
      nextSession: {
        id: r.session_id,
        startsAt: new Date(r.starts_at_ms).toISOString(),
        endsAt: new Date(r.ends_at_ms).toISOString(),
        timezone: r.timezone,
        availableSeats: Math.max(0, r.seats),
      },
      distanceKm: r.distance_m === null ? null : Math.round(r.distance_m / 100) / 10,
    }));
  }
}
