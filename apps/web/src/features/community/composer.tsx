'use client';

import { apiKey, unwrap, type MediaView } from '@hobbi/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PenLineIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { MediaUpload } from '@/components/kit';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

type Visibility = 'public' | 'followers' | 'members';

/**
 * E13: text up to 5000 characters and an image (Q-42 allows up to 10; one keeps the composer
 * simple). The image uploads privately and shows only to the author until approved (BR-COM-3). In
 * a community (`communityClubId`), members-only posts are offered and are the default.
 */
/** `actAs`: staff with `community.moderate` post as the club in its own community (C15). */
export function Composer({ community, actAs }: { community?: { id: string; name: string }; actAs?: boolean }) {
  const { m, f, errorMessage } = useI18n();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [visibility, setVisibility] = useState<Visibility>(community ? 'members' : 'public');
  const [media, setMedia] = useState<MediaView[]>([]);
  const options: Visibility[] = community ? ['members', 'followers', 'public'] : ['public', 'followers'];
  const publish = useMutation({
    mutationFn: () =>
      unwrap(
        api().POST('/v1/posts', {
          body: {
            body: body.trim(),
            visibility,
            ...(community ? { communityClubId: community.id } : {}),
            ...(community && actAs ? { actingClubId: community.id } : {}),
            mediaIds: media.map((x) => x.id),
          },
        }),
      ),
    onSuccess: async () => {
      setBody('');
      setMedia([]);
      setOpen(false);
      toast.success(m.community.published);
      await Promise.all([queryClient.invalidateQueries({ queryKey: apiKey('/v1/feed') }), queryClient.invalidateQueries({ queryKey: apiKey('/v1/clubs/{clubId}/posts') })]);
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button data-testid="compose-open">
          <PenLineIcon data-icon="inline-start" aria-hidden />
          {community ? m.clubProfile.postHere : m.community.compose}
        </Button>
      </DialogTrigger>
      <DialogContent className="glass glass-thick sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{community ? f(m.community.composeIn, { club: community.name }) : m.community.compose}</DialogTitle>
          <DialogDescription className="sr-only">{m.community.body}</DialogDescription>
        </DialogHeader>
        {publish.error ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{errorMessage(publish.error)}</AlertDescription>
          </Alert>
        ) : null}
        <Field>
          <FieldLabel htmlFor="compose-body">{m.community.body}</FieldLabel>
          <Textarea id="compose-body" rows={5} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} dir="auto" />
        </Field>
        <Field>
          <FieldLabel>{m.community.visibility}</FieldLabel>
          <ToggleGroup type="single" variant="outline" value={visibility} onValueChange={(v) => v && setVisibility(v as Visibility)} className="flex-wrap justify-start">
            {options.map((v) => (
              <ToggleGroupItem key={v} value={v} className="min-h-10 px-3" data-testid={`visibility-${v}`}>
                {m.community.visibilityOptions[v]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
        <MediaUpload purpose="post" label={m.community.addImage} onUploaded={(x) => setMedia([x])} testId="compose-media" />
        <Button onClick={() => publish.mutate()} disabled={(!body.trim() && media.length === 0) || publish.isPending} data-testid="compose-publish">
          {m.community.publish}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
