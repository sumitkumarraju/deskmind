// Adapted from https://ui.aceternity.com/components/file-upload (full-panel drop
// overlay, flat bg at 92%, no grid background, no backdrop blur).
import { UploadSimple } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

type Props = {
  active: boolean;
  heading: string;
  caption: string;
  chip?: { name: string; size: string } | null;
};

/** Overlay shown while files are dragged over a panel. Place inside a `relative` container. */
export function Dropzone({ active, heading, caption, chip }: Props) {
  const visible = active || !!chip;
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.12, ease: EASE_OUT } }}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
          className="pointer-events-none absolute inset-0 z-40 bg-bg/92"
        >
          <div className="absolute inset-3 grid place-items-center rounded-2xl border-2 border-dashed border-accent">
            <div className="flex flex-col items-center px-8 text-center">
              <div className="grid size-10 place-items-center rounded-xl bg-sunken">
                <UploadSimple size={24} aria-hidden className="text-muted" />
              </div>
              <p className="mt-4 text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">{heading}</p>
              <p className="mt-2 max-w-[44ch] text-[14px] leading-5 text-muted">{caption}</p>
              {chip && (
                <motion.div
                  initial={{ opacity: 0, transform: 'scale(0.96)' }}
                  animate={{ opacity: 1, transform: 'scale(1)', transition: { duration: 0.2, ease: EASE_OUT } }}
                  className="mt-4 flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-[14px] leading-5 text-ink shadow-card"
                >
                  <span className="max-w-[32ch] truncate">{chip.name}</span>
                  <span className="font-mono text-[12px] tabular-nums text-muted">{chip.size}</span>
                </motion.div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

type DropHandlers = {
  onDragEnter: (e: DragEvent<HTMLElement>) => void;
  onDragOver: (e: DragEvent<HTMLElement>) => void;
  onDragLeave: (e: DragEvent<HTMLElement>) => void;
  onDrop: (e: DragEvent<HTMLElement>) => void;
};

/** Drag-and-drop file tracking for a panel. Passes dropped File objects on; never reads them. */
export function useFileDrop(onFiles: (files: File[]) => void): { active: boolean; bind: DropHandlers; cancel(): void } {
  const depth = useRef(0);
  const [active, setActive] = useState(false);
  const onFilesRef = useRef(onFiles);
  useLayoutEffect(() => {
    onFilesRef.current = onFiles;
  });

  const cancel = useCallback(() => {
    depth.current = 0;
    setActive(false);
  }, []);

  const bind = useMemo<DropHandlers>(
    () => ({
      onDragEnter(e) {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        depth.current += 1;
        setActive(true);
      },
      onDragOver(e) {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      },
      onDragLeave(e) {
        if (!e.dataTransfer.types.includes('Files')) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setActive(false);
      },
      onDrop(e) {
        e.preventDefault();
        depth.current = 0;
        setActive(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onFilesRef.current(files);
      },
    }),
    [],
  );

  return { active, bind, cancel };
}
