import { sql, type SQL } from 'drizzle-orm';

/**
 * The community visibility rules (BR-COM-1..5, BR-SAF-1, BR-ACC-7, BR-CLB-9) as SQL conditions.
 * Every post, comment and story the API returns, counts or serves media for goes through these,
 * as people go through `visiblePerson` (M7). Each fragment is parenthesized, so it stays one
 * condition under `NOT`, `OR` or `AND` (the M8 lesson).
 */

const col = (alias: string, column: string) => sql.raw(`${alias}.${column}`);

/** The viewer is the club's owner or holds `community.moderate`. */
export function isModerator(club: SQL, viewer: string): SQL {
  return sql`(EXISTS (SELECT 1 FROM club_staff vms WHERE vms.club_id = ${club} AND vms.user_id = ${viewer}::uuid
    AND (vms.role = 'owner' OR 'community.moderate'::club_permission = ANY(vms.permissions))))`;
}

/** The viewer is on the club's staff, in any role. */
export function isStaff(club: SQL, viewer: string): SQL {
  return sql`(EXISTS (SELECT 1 FROM club_staff vss WHERE vss.club_id = ${club} AND vss.user_id = ${viewer}::uuid))`;
}

/** The viewer is an active member of the club's community. */
export function isMember(club: SQL, viewer: string): SQL {
  return sql`(EXISTS (SELECT 1 FROM club_memberships vcm WHERE vcm.club_id = ${club} AND vcm.user_id = ${viewer}::uuid AND vcm.status = 'active'))`;
}

const activeClub = (club: SQL) => sql`(EXISTS (SELECT 1 FROM clubs vac WHERE vac.id = ${club} AND vac.status = 'active' AND vac.deleted_at IS NULL))`;
const activeUser = (user: SQL) => sql`(EXISTS (SELECT 1 FROM users vau WHERE vau.id = ${user} AND vau.status = 'active'))`;
const blockedEitherWay = (user: SQL, viewer: string) => sql`(EXISTS (SELECT 1 FROM user_blocks vub
  WHERE (vub.blocker_id = ${viewer}::uuid AND vub.blocked_id = ${user}) OR (vub.blocker_id = ${user} AND vub.blocked_id = ${viewer}::uuid)))`;

/**
 * Post `p` is shown to `viewer` (null: anonymous).
 * - Status: `active`; `hidden` only for its author (Q-44) and the community's moderators; never `removed`.
 * - The author is active, unless the post was made as a club (club content outlives its writer).
 * - Its community club is active, or the viewer is on its staff.
 * - No block either way with the author, except for posts made as a club (Q-34).
 * - The community's moderators see every post in it that is not removed (Q-45).
 * - Visibility: `public`; `followers` of the author, or of the acting club (and its staff);
 *   `members`: active members and staff of the community. The author always sees their own.
 */
export function visiblePost(p: string, viewer: string | null): SQL {
  const author = col(p, 'author_user_id');
  const acting = col(p, 'acting_club_id');
  const community = col(p, 'community_club_id');
  const status = col(p, 'status');
  const visibility = col(p, 'visibility');
  const clubOk = (staffOverride: SQL | null) =>
    staffOverride ? sql`(${community} IS NULL OR ${activeClub(community)} OR ${staffOverride})` : sql`(${community} IS NULL OR ${activeClub(community)})`;
  const authorOk = sql`(${acting} IS NOT NULL OR ${activeUser(author)})`;
  if (viewer === null) {
    return sql`(${status} = 'active' AND ${visibility} = 'public' AND ${authorOk} AND ${clubOk(null)})`;
  }
  const own = sql`(${author} = ${viewer}::uuid)`;
  // Q-45: moderation acts for the club. In their community, moderators see everything that is not
  // removed, whatever the visibility and whatever blocks they are part of (like Q-34 for club content).
  const moderator = sql`(${community} IS NOT NULL AND ${isModerator(community, viewer)})`;
  return sql`(
    ${status} <> 'removed'
    AND (${status} = 'active' OR ${own} OR ${moderator})
    AND ${authorOk}
    AND ${clubOk(isStaff(community, viewer))}
    AND (${moderator} OR ${acting} IS NOT NULL OR ${own} OR NOT ${blockedEitherWay(author, viewer)})
    AND (
      ${moderator}
      OR ${visibility} = 'public'
      OR ${own}
      OR (${visibility} = 'followers' AND (
        (${acting} IS NULL AND EXISTS (SELECT 1 FROM user_follows vf WHERE vf.follower_id = ${viewer}::uuid AND vf.followee_id = ${author}))
        OR (${acting} IS NOT NULL AND (EXISTS (SELECT 1 FROM club_follows vcf WHERE vcf.user_id = ${viewer}::uuid AND vcf.club_id = ${acting})
                                       OR ${isStaff(acting, viewer)}))))
      OR (${visibility} = 'members' AND (${isMember(community, viewer)} OR ${isStaff(community, viewer)}))
    ))`;
}

/**
 * Comment `c` on post `p` is shown to `viewer`: the post is visible, the comment is `active`
 * (`hidden` for its author and the community's moderators), and its writer is shown: an active
 * club for club comments, else an active person with no block either way.
 */
export function visibleComment(c: string, p: string, viewer: string | null): SQL {
  const author = col(c, 'author_user_id');
  const acting = col(c, 'acting_club_id');
  const status = col(c, 'status');
  const community = col(p, 'community_club_id');
  const writer = sql`((${acting} IS NOT NULL AND ${activeClub(acting)}) OR (${acting} IS NULL AND ${activeUser(author)}))`;
  if (viewer === null) return sql`(${visiblePost(p, null)} AND ${status} = 'active' AND ${writer})`;
  const moderator = sql`(${community} IS NOT NULL AND ${isModerator(community, viewer)})`;
  return sql`(
    ${visiblePost(p, viewer)}
    AND ${status} <> 'removed'
    AND (${status} = 'active' OR ${author} = ${viewer}::uuid OR ${moderator})
    AND ${writer}
    AND (${moderator} OR ${acting} IS NOT NULL OR ${author} = ${viewer}::uuid OR NOT ${blockedEitherWay(author, viewer)}))`;
}

/**
 * Story `s` is shown to `viewer` (never anonymously): unexpired and `active`. Its author always
 * sees it. Others need approved media (Q-43), an active author (or club for club stories), no
 * block either way with a person, and to follow the person or the club, or be the club's staff.
 */
export function visibleStory(s: string, viewer: string | null): SQL {
  if (viewer === null) return sql`(false)`;
  const author = col(s, 'author_user_id');
  const acting = col(s, 'acting_club_id');
  return sql`(
    ${col(s, 'status')} = 'active' AND ${col(s, 'expires_at')} > now()
    AND (
      ${author} = ${viewer}::uuid
      OR (
        EXISTS (SELECT 1 FROM media vsm WHERE vsm.id = ${col(s, 'media_id')} AND vsm.status = 'approved')
        AND (
          (${acting} IS NULL AND ${activeUser(author)} AND NOT ${blockedEitherWay(author, viewer)}
            AND EXISTS (SELECT 1 FROM user_follows vsf WHERE vsf.follower_id = ${viewer}::uuid AND vsf.followee_id = ${author}))
          OR (${acting} IS NOT NULL AND ((${activeClub(acting)}
            AND EXISTS (SELECT 1 FROM club_follows vscf WHERE vscf.user_id = ${viewer}::uuid AND vscf.club_id = ${acting}))
            OR ${isStaff(acting, viewer)}))))
    ))`;
}
