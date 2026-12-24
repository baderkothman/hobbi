import { uploadMedia, UPLOAD_LIMITS, type MediaView, type UploadPurpose } from '@hobbi/api-client';
import * as DocumentPicker from 'expo-document-picker';
import { File, UploadType } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { api } from './session';

export type PickSource = 'photo' | 'document';
export interface Picked {
  uri: string;
  name: string;
  contentType: string;
  sizeBytes: number;
}

/** Opens the photo library or the document picker; null when the person cancels. */
export async function pickFile(source: PickSource, purpose: UploadPurpose): Promise<Picked | null> {
  const allowed = UPLOAD_LIMITS[purpose].types;
  if (source === 'photo') {
    // quality 1: keep the original bytes, so the size the upload URL is signed for is the size sent.
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false });
    if (res.canceled || !res.assets[0]) return null;
    const a = res.assets[0];
    const file = new File(a.uri);
    return { uri: a.uri, name: a.fileName ?? 'photo.jpg', contentType: a.mimeType ?? 'image/jpeg', sizeBytes: file.size };
  }
  const res = await DocumentPicker.getDocumentAsync({ type: allowed, copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets[0]) return null;
  const a = res.assets[0];
  return { uri: a.uri, name: a.name, contentType: a.mimeType ?? 'application/pdf', sizeBytes: new File(a.uri).size };
}

/**
 * Initiate → PUT the file's bytes to the presigned URL with exactly the headers it requires
 * (expo-file-system streams the file; no base64 round trip) → complete. Same flow as the web.
 */
export async function uploadPicked(picked: Picked, purpose: UploadPurpose, clubId?: string, onProgress?: (ratio: number) => void): Promise<MediaView> {
  return uploadMedia(api, {
    purpose,
    contentType: picked.contentType as never,
    sizeBytes: picked.sizeBytes,
    ...(clubId ? { clubId } : {}),
    put: async (u) => {
      const result = await new File(picked.uri).upload(u.url, {
        httpMethod: u.method as 'PUT',
        uploadType: UploadType.BINARY_CONTENT,
        // The platform HTTP stack sets Content-Length and Host itself; Android refuses them from callers.
        headers: Object.fromEntries(Object.entries(u.headers).filter(([k]) => !['content-length', 'host'].includes(k.toLowerCase()))),
        onProgress: onProgress ? (p) => onProgress(p.bytesSent / Math.max(1, p.totalBytes)) : undefined,
      });
      if (result.status < 200 || result.status >= 300) throw new Error(`Upload failed with ${result.status}`);
    },
  });
}
