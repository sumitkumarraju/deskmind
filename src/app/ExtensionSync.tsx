import { useEffect } from 'react';
import { linkExtension } from './extensionHistory.ts';

export function ExtensionSync() {
  useEffect(() => linkExtension(), []);
  return null;
}
