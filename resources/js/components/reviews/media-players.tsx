import { AlertTriangle, Download, Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatDuration } from '@/components/reviews/review-kind';
import { useTranslation } from '@/hooks/use-translation';
import { cn } from '@/lib/utils';

/**
 * One review plays at a time: starting a voice message or a video stops
 * whichever was playing, in a card or in the popup.
 */
let stopCurrent: (() => void) | null = null;

function claimPlayback(stop: () => void): void {
    if (stopCurrent && stopCurrent !== stop) {
        stopCurrent();
    }

    stopCurrent = stop;
}

type PlayState = 'idle' | 'playing' | 'paused' | 'error';

/** Bar heights of the voice message's drawn waveform. Decorative. */
const WAVE = [
    6, 10, 16, 22, 14, 26, 30, 18, 12, 20, 28, 34, 24, 16, 10, 18, 26, 32, 22,
    14, 20, 28, 18, 10, 16, 24, 30, 20, 12, 8, 14, 10,
];

/**
 * Shared wiring of a media element: state, elapsed time and the duration
 * once the file tells it. `fallbackDuration` is what was saved with the
 * review, shown until then.
 */
function useMedia<T extends HTMLMediaElement>(fallbackDuration: number | null) {
    const ref = useRef<T>(null);
    const [state, setState] = useState<PlayState>('idle');
    const [elapsed, setElapsed] = useState(0);
    const [measured, setMeasured] = useState<number | null>(null);

    const duration = measured ?? fallbackDuration ?? 0;

    useEffect(() => {
        const media = ref.current;

        // Leaving the page or closing the popup stops the sound.
        return () => media?.pause();
    }, []);

    const toggle = () => {
        const media = ref.current;

        if (!media || state === 'error') {
            return;
        }

        if (state === 'playing') {
            media.pause();

            return;
        }

        claimPlayback(() => media.pause());
        media.play().catch(() => setState('error'));
    };

    const handlers = {
        onPlay: () => setState('playing'),
        onPause: () =>
            setState((current) => (current === 'error' ? current : 'paused')),
        onEnded: () => {
            setState('idle');
            setElapsed(0);
        },
        onError: () => setState('error'),
        onTimeUpdate: () => setElapsed(ref.current?.currentTime ?? 0),
        onLoadedMetadata: () => {
            const value = ref.current?.duration;

            if (value && Number.isFinite(value)) {
                setMeasured(value);
            }
        },
    };

    return { ref, state, elapsed, duration, toggle, handlers };
}

/**
 * A voice message: play, a waveform that fills as it plays, and the time.
 * When the device cannot play the file, it says so instead of staying
 * silent.
 */
export function AudioPlayer({
    src,
    duration: savedDuration,
    className,
}: {
    src: string;
    duration: number | null;
    className?: string;
}) {
    const { t } = useTranslation();
    const { ref, state, elapsed, duration, toggle, handlers } =
        useMedia<HTMLAudioElement>(savedDuration);
    const played = duration > 0 ? Math.min(1, elapsed / duration) : 0;

    return (
        <div
            className={cn(
                'flex items-center gap-3 rounded-xl border bg-card p-3.5',
                className,
            )}
        >
            <audio ref={ref} src={src} preload="none" {...handlers} />
            <button
                type="button"
                onClick={(event) => {
                    event.stopPropagation();
                    toggle();
                }}
                disabled={state === 'error'}
                aria-label={state === 'playing' ? t('Pause') : t('Play')}
                className="flex size-11 flex-none items-center justify-center rounded-full bg-primary text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:bg-muted disabled:text-muted-foreground"
            >
                {state === 'playing' ? (
                    <Pause className="size-[18px] fill-current" />
                ) : (
                    <Play className="size-[18px] translate-x-px fill-current" />
                )}
            </button>
            {state === 'error' ? (
                <span className="text-xs font-semibold text-destructive-text">
                    {t("Can't be played on this device")}
                </span>
            ) : (
                <>
                    <div
                        aria-hidden
                        className="flex h-9 min-w-0 flex-1 items-center gap-0.5 overflow-hidden"
                    >
                        {WAVE.map((height, index) => (
                            <i
                                key={index}
                                style={{ height }}
                                className={cn(
                                    'max-w-1.5 flex-[1_0_2px] rounded-sm',
                                    index / WAVE.length < played
                                        ? 'bg-primary'
                                        : 'bg-primary/25',
                                )}
                            />
                        ))}
                    </div>
                    <span className="flex-none text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatDuration(elapsed)} / {formatDuration(duration)}
                    </span>
                </>
            )}
        </div>
    );
}

/**
 * A short customer video, usually filmed upright. Fills its parent; the
 * parent decides the frame.
 */
export function VideoPlayer({
    src,
    duration: savedDuration,
    downloadUrl,
}: {
    src: string;
    duration: number | null;
    /** Offered when the device cannot play the file. */
    downloadUrl?: string;
}) {
    const { t } = useTranslation();
    const { ref, state, elapsed, duration, toggle, handlers } =
        useMedia<HTMLVideoElement>(savedDuration);
    const played = duration > 0 ? Math.min(1, elapsed / duration) : 0;

    const onToggle = (event: React.MouseEvent) => {
        event.stopPropagation();
        toggle();
    };

    return (
        <div className="relative size-full overflow-hidden bg-black">
            {/* #t=0.1 makes the browser draw the first frame as a poster. */}
            <video
                ref={ref}
                src={`${src}#t=0.1`}
                playsInline
                preload="metadata"
                className="block size-full object-cover"
                {...handlers}
            />

            {state === 'error' ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-black/80 p-4 text-center text-sm font-semibold text-white">
                    <AlertTriangle className="size-6" aria-hidden />
                    {t("This video can't be played on this device")}
                    {downloadUrl && (
                        <a
                            href={downloadUrl}
                            onClick={(event) => event.stopPropagation()}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-semibold text-neutral-900"
                        >
                            <Download className="size-4" />
                            {t('Download')}
                        </a>
                    )}
                </div>
            ) : (
                <>
                    {state !== 'playing' && (
                        <button
                            type="button"
                            onClick={onToggle}
                            aria-label={t('Play')}
                            className="absolute inset-0 m-auto flex size-[60px] items-center justify-center rounded-full bg-white/90 text-[#4A1638] outline-none focus-visible:ring-3 focus-visible:ring-white/60"
                        >
                            <Play className="size-6 translate-x-0.5 fill-current" />
                        </button>
                    )}
                    <div className="absolute inset-x-0 bottom-0 flex items-center gap-2.5 bg-gradient-to-t from-black/60 to-transparent px-3 py-2.5 text-xs text-white">
                        <button
                            type="button"
                            onClick={onToggle}
                            aria-label={
                                state === 'playing' ? t('Pause') : t('Play')
                            }
                            className="flex size-8 flex-none items-center justify-center rounded-full bg-white/20 outline-none focus-visible:ring-3 focus-visible:ring-white/60"
                        >
                            {state === 'playing' ? (
                                <Pause className="size-3.5 fill-current" />
                            ) : (
                                <Play className="size-3.5 translate-x-px fill-current" />
                            )}
                        </button>
                        <div className="h-1 flex-1 overflow-hidden rounded-sm bg-white/35">
                            <div
                                className="h-full bg-white"
                                style={{ width: `${played * 100}%` }}
                            />
                        </div>
                        <span className="tabular-nums">
                            {formatDuration(elapsed)} /{' '}
                            {formatDuration(duration)}
                        </span>
                    </div>
                </>
            )}
        </div>
    );
}
