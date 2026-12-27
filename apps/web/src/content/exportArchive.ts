import { useState } from 'react';
import { apiDownload } from '../api/apiClient';
import { useResultToast } from './resultToast';

/** A file name from a command, event, or reward name: what file systems accept, never empty. */
export const exportFileName = (name: string): string => `runge-bot-${name.replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '') || 'export'}.zip`;

/** Hands the browser a file to save. */
export const saveFile = (content: Blob, fileName: string): void => {
  const file = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = file;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(file);
};

/**
 * Downloads a partial export archive (one command, event, or overlay alert with what it needs), the
 * same kind of file the import reads. A failure shows as a toast.
 */
export const useExportArchive = () => {
  const [pending, setPending] = useState(false);
  const { failed } = useResultToast();
  const download = async (path: string, fileName: string) => {
    setPending(true);
    try {
      saveFile(await apiDownload(path), fileName);
    } catch (error) {
      failed(error);
    } finally {
      setPending(false);
    }
  };
  return { pending, download };
};
