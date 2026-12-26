import { Directory, File, Paths } from 'expo-file-system';
import { Platform, Share } from 'react-native';

const DOCUMENTS = 'content://com.android.externalstorage.documents/document/primary%3ADocuments';

/**
 * Hands a text file to the person without an extra dependency: on iOS through the share sheet (save to
 * Files, mail, calendar…); on Android saved into a folder they pick, opening in Documents (Android
 * refuses the storage root). Returns `false` when they cancel the folder picker.
 */
export async function saveTextFile(name: string, mimeType: string, text: string): Promise<boolean> {
  if (Platform.OS === 'ios') {
    const file = new File(Paths.cache, name);
    file.create({ overwrite: true });
    file.write(text);
    await Share.share({ url: file.uri });
    return true;
  }
  const folder = await Directory.pickDirectoryAsync(DOCUMENTS).catch(() => null);
  if (!folder) return false;
  folder.createFile(name, mimeType).write(text);
  return true;
}
