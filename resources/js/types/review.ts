export type ReviewKind = 'screenshot' | 'voice' | 'video' | 'text';

export type ReviewSource =
    'whatsapp' | 'instagram' | 'facebook' | 'phone' | 'other';

export type ReviewFile = {
    id: number;
    /** Served through the app, to the review's business only. */
    url: string;
    name: string;
    size: number;
    /** Seconds, for a voice message or a video. */
    duration: number | null;
};

export type Review = {
    id: number;
    kind: ReviewKind;
    product: {
        id: number;
        name: string;
        thumbnail: string | null;
        store: string | null;
    };
    order: { id: number; reference: string | null } | null;
    /** The customer's words, for a text review. */
    text: string | null;
    /** What a screenshot, voice message or video says, in short. */
    transcript: string | null;
    customer_name: string | null;
    customer_city: string | null;
    source: ReviewSource;
    note: string | null;
    /** The customer agreed to be used in ads. */
    consent: boolean;
    author: { id: number; name: string; role: string } | null;
    created_at: string | null;
    files: ReviewFile[];
};

/** A product as the "Add review" popup lists it. */
export type ReviewProductOption = {
    id: number;
    name: string;
    thumbnail: string | null;
    /** Null for a product added by hand: it comes with every store. */
    store_id?: number | null;
    store: string | null;
    reviews_count?: number;
    /** False when the product is outside this agent's stores. */
    can_review?: boolean;
};

/** A store the "Add review" popup offers before its products. */
export type ReviewStoreOption = { id: number; name: string };

export type ReviewFilters = {
    search?: string;
    kind?: string;
    product_id?: string;
    store_id?: string;
    date?: string;
    by?: string;
    sort?: string;
};

/** Per file kind: what the server accepts, checked before uploading. */
export type ReviewLimits = Record<
    Exclude<ReviewKind, 'text'>,
    { extensions: string[]; maxBytes: number }
>;
