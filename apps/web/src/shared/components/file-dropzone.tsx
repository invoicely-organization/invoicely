import { useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent, type RefObject } from 'react';
import { CameraIcon, UploadIcon } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { cn } from '../ui/utils';
import {
  checkFiles,
  DEFAULT_ACCEPT,
  DEFAULT_MAX_FILES,
  DEFAULT_MAX_SIZE_BYTES,
  type FileDropzoneResult,
} from './file-dropzone-check';
import { fileDropzoneTexts } from './texts';

// INV-105: FileDropzone takes files (dropped on it, chosen with „Избери файлове“ or the keyboard) and gives the screen,
// for every file, "accepted" or "rejected" with the reason. It uploads nothing itself. On a phone (under 768 px,
// ADR-001 §17) the button is „Снимай документ“ and opens the camera directly (`capture`).

export interface FileDropzoneProps {
  /** Called once for each drop or choice, with one result per file in the order of the files. */
  readonly onFiles: (results: readonly FileDropzoneResult[]) => void;
  /** The MIME types it accepts; default PDF, JPG and PNG. */
  readonly accept?: readonly string[];
  /** Default 20 MB. */
  readonly maxSizeBytes?: number;
  /** Default 50 at once. */
  readonly maxFiles?: number;
  readonly disabled?: boolean;
  readonly className?: string;
}

export function FileDropzone({
  onFiles,
  accept = DEFAULT_ACCEPT,
  maxSizeBytes = DEFAULT_MAX_SIZE_BYTES,
  maxFiles = DEFAULT_MAX_FILES,
  disabled = false,
  className,
}: FileDropzoneProps) {
  const chooseRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const photoTypes = accept.filter((type) => type.startsWith('image/'));

  const take = (files: readonly File[]) => {
    if (disabled || files.length === 0) return;
    onFiles(checkFiles(files, { accept, maxSizeBytes, maxFiles }));
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    take(Array.from(event.target.files ?? []));
    // The same file can be chosen again.
    event.target.value = '';
  };

  // ADR-001 §16, INV-105 К11: Enter and Space open the choice of files at once, on the key press itself. A button
  // reacts to Space only when the key is released, a step later than to Enter; here both keys take the same path.
  const openOnKey = (input: RefObject<HTMLInputElement | null>) => (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (!disabled && !event.repeat) input.current?.click();
  };

  const onDragEnter =(event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current += 1;
    if (!disabled) setDragging(true);
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    take(Array.from(event.dataTransfer.files));
  };

  return (
    <div
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn(
        'flex w-full min-w-0 flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-input bg-background p-card text-center',
        dragging && 'border-primary bg-accent',
        disabled && 'opacity-50',
        className,
      )}
    >
      <UploadIcon className="size-8 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">{fileDropzoneTexts.prompt}</p>
      <Button type="button" variant="outline" className="hidden md:inline-flex" disabled={disabled} onClick={() => chooseRef.current?.click()} onKeyDown={openOnKey(chooseRef)}>
        <UploadIcon aria-hidden="true" />
        {fileDropzoneTexts.choose}
      </Button>
      <Button type="button" variant="outline" className="md:hidden" disabled={disabled} onClick={() => cameraRef.current?.click()} onKeyDown={openOnKey(cameraRef)}>
        <CameraIcon aria-hidden="true" />
        {fileDropzoneTexts.camera}
      </Button>
      <Input ref={chooseRef} type="file" multiple accept={accept.join(',')} tabIndex={-1} className="hidden" disabled={disabled} onChange={onChange} />
      <Input
        ref={cameraRef}
        type="file"
        accept={photoTypes.length > 0 ? photoTypes.join(',') : 'image/*'}
        capture="environment"
        tabIndex={-1}
        className="hidden"
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
}
