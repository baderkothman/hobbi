'use client';

import { apiKey, flattenPages, nextCursor, unwrap, type components, type MediaView } from '@hobbi/api-client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon, PlusIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmButton, MediaUpload, useFormat } from '@/components/kit';
import { AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api, useMe } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { PersonAvatar } from '@/features/social/person-row';

type Story = components['schemas']['StoryView'];
type Group = { key: string; name: string; avatar: { url?: string | null } | null; stories: Story[]; mine: boolean };
const SLIDE_MS = 5000;

/** Groups the feed by author (a person, or the club a story was posted as), keeping feed order. */
function groupStories(stories: Story[], meId: string | undefined): Group[] {
  const groups = new Map<string, Group>();
  for (const s of stories) {
    const key = s.club ? `club:${s.club.id}` : `person:${s.author?.id ?? 'unknown'}`;
    const g = groups.get(key) ?? { key, name: s.club?.name ?? s.author?.displayName ?? '', avatar: s.club ? null : (s.author?.avatar ?? null), stories: [], mine: !s.club && s.author?.id === meId };
    g.stories.push(s);
    groups.set(key, g);
  }
  // Oldest first inside a group, as stories are told.
  return [...groups.values()].map((g) => ({ ...g, stories: [...g.stories].reverse() }));
}

/**
 * E14: the stories rail on the feed (people and clubs you follow, and your own, for 24 hours), a
 * viewer with previous/next (arrow keys too), pause and auto-advance, and "Add a story".
 */
export function StoriesRail() {
  const { m, f } = useI18n();
  const me = useMe();
  const stories = useInfiniteQuery({
    queryKey: apiKey('/v1/stories'),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api().GET('/v1/stories', { params: { query: { cursor: pageParam, limit: 50 } } })),
    getNextPageParam: nextCursor,
  });
  const groups = groupStories(flattenPages(stories.data?.pages), me.data?.id);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section aria-label={m.explore.stories} className="flex flex-col gap-2" data-testid="stories-rail">
      <ul className="flex gap-3 overflow-x-auto pb-1">
        {me.data?.accountType === 'explorer' ? (
          <li>
            <StoryComposer />
          </li>
        ) : null}
        {groups.map((g, i) => (
          <li key={g.key}>
            <button type="button" onClick={() => setOpen(i)} className="flex w-16 flex-col items-center gap-1" aria-label={f(m.explore.storyOf, { name: g.name })} data-testid="story-ring">
              <span className="rounded-full p-0.5 ring-2 ring-primary">
                <PersonAvatar person={{ displayName: g.name || '?', avatar: g.avatar }} className="size-14" />
              </span>
              <bdi className="w-full truncate text-center text-xs">{g.mine ? m.explore.you : g.name}</bdi>
            </button>
          </li>
        ))}
      </ul>
      {open !== null && groups[open] ? <StoryViewer groups={groups} start={open} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}

function StoryViewer({ groups, start, onClose }: { groups: Group[]; start: number; onClose: () => void }) {
  const { m, f, errorMessage } = useI18n();
  const fmt = useFormat();
  const queryClient = useQueryClient();
  const [pos, setPos] = useState({ g: start, s: 0 });
  const [paused, setPaused] = useState(false);
  const group = groups[pos.g];
  const story = group?.stories[pos.s];
  const step = (dir: 1 | -1) =>
    setPos((p) => {
      const g = groups[p.g]!;
      if (dir === 1) {
        if (p.s + 1 < g.stories.length) return { g: p.g, s: p.s + 1 };
        if (p.g + 1 < groups.length) return { g: p.g + 1, s: 0 };
        onClose();
        return p;
      }
      if (p.s > 0) return { g: p.g, s: p.s - 1 };
      if (p.g > 0) return { g: p.g - 1, s: groups[p.g - 1]!.stories.length - 1 };
      return p;
    });
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => step(1), SLIDE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart the timer per slide
  }, [pos, paused]);
  const remove = useMutation({
    mutationFn: (storyId: string) => unwrap(api().DELETE('/v1/stories/{storyId}', { params: { path: { storyId } } })),
    onSuccess: async () => {
      toast.success(m.explore.storyDeleted);
      onClose();
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/stories') });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!group || !story) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-w-sm gap-3 bg-black p-3 text-white sm:max-w-sm"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') step(document.dir === 'rtl' ? -1 : 1);
          if (e.key === 'ArrowLeft') step(document.dir === 'rtl' ? 1 : -1);
          if (e.key === ' ') {
            e.preventDefault();
            setPaused((p) => !p);
          }
        }}
        data-testid="story-viewer"
      >
        <DialogTitle className="text-sm font-semibold">
          <bdi>{group.name}</bdi> · <span className="font-normal opacity-80">{fmt.date(story.createdAt, { timeStyle: 'short' })}</span>
        </DialogTitle>
        <DialogDescription className="sr-only">{f(m.explore.storyOf, { name: group.name })}</DialogDescription>
        <div className="flex gap-1" aria-hidden>
          {group.stories.map((s, i) => (
            <span key={s.id} className={`h-0.5 flex-1 rounded-full ${i <= pos.s ? 'bg-white' : 'bg-white/30'}`} />
          ))}
        </div>
        {story.media.url ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed, expiring URLs
          <img src={story.media.url} alt={story.caption ?? ''} className="aspect-[9/16] w-full rounded-[var(--hb-radius-m)] object-cover" data-testid="story-image" />
        ) : (
          <div className="aspect-[9/16] w-full rounded-[var(--hb-radius-m)] bg-white/10" />
        )}
        {story.caption ? (
          <p className="text-sm" dir="auto" data-testid="story-caption">
            {story.caption}
          </p>
        ) : null}
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/10" onClick={() => step(-1)} aria-label={m.explore.previous}>
            <ChevronLeftIcon className="rtl:rotate-180" aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/10" onClick={() => setPaused((p) => !p)} aria-label={paused ? m.explore.play : m.explore.pause} data-testid="story-pause">
            {paused ? <PlayIcon aria-hidden /> : <PauseIcon aria-hidden />}
          </Button>
          <Button variant="ghost" size="icon" className="text-white hover:bg-white/10" onClick={() => step(1)} aria-label={m.explore.next} data-testid="story-next">
            <ChevronRightIcon className="rtl:rotate-180" aria-hidden />
          </Button>
          <span className="flex-1" />
          {group.mine ? (
            <ConfirmButton
              trigger={
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="sm" className="text-white hover:bg-white/10" onClick={() => setPaused(true)} data-testid="story-delete">
                    {m.explore.deleteStory}
                  </Button>
                </AlertDialogTrigger>
              }
              title={m.explore.deleteStoryTitle}
              body={m.explore.deleteStoryBody}
              confirmLabel={m.explore.deleteStory}
              pending={remove.isPending}
              onConfirm={() => remove.mutate(story.id)}
            />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StoryComposer() {
  const { m, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [media, setMedia] = useState<MediaView | null>(null);
  const [caption, setCaption] = useState('');
  const publish = useMutation({
    mutationFn: () => unwrap(api().POST('/v1/stories', { body: { mediaId: media!.id, ...(caption.trim() ? { caption: caption.trim() } : {}) } })),
    onSuccess: async () => {
      setOpen(false);
      setMedia(null);
      setCaption('');
      toast.success(m.explore.storyPublished);
      await queryClient.invalidateQueries({ queryKey: apiKey('/v1/stories') });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className="flex w-16 flex-col items-center gap-1" data-testid="story-add">
          <span className="flex size-[60px] items-center justify-center rounded-full border-2 border-dashed border-border">
            <PlusIcon aria-hidden />
          </span>
          <span className="w-full truncate text-center text-xs">{m.explore.addStory}</span>
        </button>
      </DialogTrigger>
      <DialogContent className="surface surface-raised sm:max-w-md">
        <DialogTitle>{m.explore.addStory}</DialogTitle>
        <DialogDescription className="sr-only">{m.explore.addStory}</DialogDescription>
        <MediaUpload purpose="story" label={m.explore.storyPhoto} onUploaded={setMedia} testId="story-upload" />
        <Field>
          <FieldLabel htmlFor="story-caption">{m.explore.storyCaption}</FieldLabel>
          <Input id="story-caption" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={200} dir="auto" />
        </Field>
        <Button disabled={!media || publish.isPending} onClick={() => publish.mutate()} data-testid="story-publish">
          {m.explore.publishStory}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
