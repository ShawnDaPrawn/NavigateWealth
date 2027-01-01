/**
 * Keep a picture that carries its words, so that a post can be made with it.
 */
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { socialMediaAIApi } from '../api';
import type { SocialImageFormatId } from '@/shared/social/imageFormats';

export function useFinishedImage() {
  return useMutation({
    mutationFn: (input: { picture: Blob; platform: SocialImageFormatId }) =>
      socialMediaAIApi.keepFinishedImage(input.picture, input.platform),
    onError: (error: Error) => {
      toast.error(error.message || 'The picture could not be added to a post.');
    },
  });
}
