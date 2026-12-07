/** Product research: cards the super admin gives a fulfilment manager. */

export type ResearchKind = 'test' | 'sample';

export type ResearchStatus = 'todo' | 'in_progress' | 'done' | 'not_found';

export type ResearchPerson = { id: number; name: string };

/** A fulfilment manager a card can be given to. */
export type ResearchManager = ResearchPerson & { businesses: number };

export type ResearchFile = { id: number; name: string; url: string };

/** A card on the board. */
export type ResearchCard = {
    id: number;
    title: string;
    kind: ResearchKind;
    status: ResearchStatus;
    due_on: string | null;
    assignee: ResearchPerson | null;
    cover: string | null;
    notes: string | null;
    images_count: number;
    links_count: number;
    items_count: number;
    items_done_count: number;
    comments_count: number;
    /** Changed by the other side since this person last opened it. */
    is_new: boolean;
    completed_at: string | null;
};

export type ResearchItem = {
    id: number;
    body: string;
    done: boolean;
    done_at?: string | null;
    /** Who ticked it. */
    done_by?: string | null;
    done_mine?: boolean;
};

export type ResearchNotFoundReason =
    'no_supplier' | 'price_too_high' | 'bad_quality' | 'out_of_stock' | 'other';

/** What was found, all optional. */
export type ResearchResult = {
    price?: number | null;
    supplier?: string | null;
    delivery_days?: number | null;
    note?: string | null;
};

export type ResearchMissing = {
    reason?: ResearchNotFoundReason | null;
    details?: string | null;
};

/** One line of the card's timeline. */
export type ResearchEvent = {
    id: number;
    type: 'created' | 'status' | 'found' | 'not_found' | 'reopened';
    status: ResearchStatus | null;
    at: string;
    by: ResearchPerson | null;
    mine: boolean;
    data: ResearchResult & ResearchMissing;
};

export type ResearchComment = {
    id: number;
    body: string | null;
    created_at: string;
    edited?: boolean;
    mine: boolean;
    can_edit?: boolean;
    can_delete?: boolean;
    author: (ResearchPerson & { role: string }) | null;
    files: ResearchFile[];
};

/** A card opened. */
export type ResearchTask = {
    id: number;
    title: string;
    description: string | null;
    notes: string | null;
    kind: ResearchKind;
    status: ResearchStatus;
    due_on: string | null;
    links: string[];
    assignee: ResearchPerson | null;
    creator: ResearchPerson | null;
    created_at: string;
    completed_at: string | null;
    images: ResearchFile[];
    items: ResearchItem[];
    comments: ResearchComment[];
    result?: ResearchResult | null;
    not_found?: ResearchMissing | null;
    events?: ResearchEvent[];
};
