import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';
import { useTranslation } from '@/hooks/use-translation';

export type ViewerPhoto = {
    id: number;
    url: string;
    /** Who sent it, already worded ("You", a name). */
    from: string;
    /** "Today 14:05" */
    when: string;
};

/**
 * A photo of the conversation, full screen, with the way to the photo
 * before and after it.
 */
export function PhotoViewer({
    photos,
    index,
    onIndex,
    onClose,
}: {
    photos: ViewerPhoto[];
    /** Which photo is shown; null closes the viewer. */
    index: number | null;
    onIndex: (index: number) => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const photo = index === null ? null : (photos[index] ?? null);

    const step = (by: number) => {
        if (index === null) {
            return;
        }

        const next = index + by;

        if (next >= 0 && next < photos.length) {
            onIndex(next);
        }
    };

    return (
        <Dialog
            open={photo !== null}
            onOpenChange={(open) => !open && onClose()}
        >
            <DialogContent
                showCloseButton={false}
                onKeyDown={(event) => {
                    if (event.key === 'ArrowLeft') {
                        step(-1);
                    } else if (event.key === 'ArrowRight') {
                        step(1);
                    }
                }}
                className="flex h-dvh max-h-dvh w-screen max-w-none flex-col gap-0 rounded-none border-0 bg-neutral-950 p-0 text-white sm:max-w-none"
            >
                {photo && index !== null && (
                    <>
                        <div className="flex flex-none items-center gap-2 px-3 py-2.5">
                            <DialogClose asChild>
                                <Button
                                    variant="ghost"
                                    size="icon-lg"
                                    aria-label={t('Close')}
                                    className="size-10 rounded-full text-white hover:bg-white/15 hover:text-white"
                                >
                                    <X className="size-5" />
                                </Button>
                            </DialogClose>
                            <div className="min-w-0 flex-1">
                                <DialogTitle className="truncate text-sm font-semibold text-white">
                                    {photo.from}
                                </DialogTitle>
                                <DialogDescription className="truncate text-xs text-white/70">
                                    {photo.when}
                                    {photos.length > 1 &&
                                        ` · ${t(':index of :count', { index: index + 1, count: photos.length })}`}
                                </DialogDescription>
                            </div>
                            <Button
                                asChild
                                variant="ghost"
                                className="h-10 rounded-full bg-white/10 px-4 text-white hover:bg-white/20 hover:text-white"
                            >
                                <a href={`${photo.url}?download=1`} download>
                                    <Download />
                                    <span className="hidden sm:inline">
                                        {t('Download')}
                                    </span>
                                </a>
                            </Button>
                        </div>

                        <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4 sm:px-16">
                            <img
                                key={photo.id}
                                src={photo.url}
                                alt={t('Photo from :name', {
                                    name: photo.from,
                                })}
                                className="max-h-full max-w-full rounded-lg object-contain"
                            />

                            {photos.length > 1 && (
                                <>
                                    <Button
                                        variant="ghost"
                                        size="icon-lg"
                                        onClick={() => step(-1)}
                                        disabled={index === 0}
                                        aria-label={t('Previous')}
                                        className="absolute top-1/2 left-2 size-11 -translate-y-1/2 rounded-full bg-white/15 text-white hover:bg-white/25 hover:text-white disabled:opacity-30"
                                    >
                                        <ChevronLeft className="size-5" />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon-lg"
                                        onClick={() => step(1)}
                                        disabled={index >= photos.length - 1}
                                        aria-label={t('Next')}
                                        className="absolute top-1/2 right-2 size-11 -translate-y-1/2 rounded-full bg-white/15 text-white hover:bg-white/25 hover:text-white disabled:opacity-30"
                                    >
                                        <ChevronRight className="size-5" />
                                    </Button>
                                </>
                            )}
                        </div>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
