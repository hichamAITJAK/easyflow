export type OrderConfirmationStatus =
    | 'new'
    | 'assigned'
    | 'confirmed'
    | 'confirmed_followup'
    | 'callback'
    | 'fake'
    | 'voicemail'
    | 'no_answer'
    | 'busy'
    | 'whatsapp_sent'
    | 'cancelled'
    | 'submitted_to_courier'
    | 'test_completed';

export type OrderDeliveryStatus =
    | 'awaiting_pickup'
    | 'ready_for_pickup'
    | 'in_transit'
    | 'out_for_delivery'
    | 'postponed'
    | 'changed'
    | 'delivery_attempt_failed'
    | 'refused'
    | 'delivered'
    | 'returned_in_transit'
    | 'return_received'
    | 'cancelled_at_courier';

/**
 * Valid source_platform values for a manually-created order (how it
 * reached the business) — platform-synced orders store their store's
 * platform slug in the same column instead.
 */
export type OrderSource =
    'whatsapp' | 'instagram' | 'facebook' | 'tiktok' | 'phone_call' | 'other';

export type OrderCancelReason =
    | 'client_unreachable'
    | 'client_changed_mind'
    | 'price_too_high'
    | 'found_cheaper'
    | 'duplicate_order'
    | 'blacklisted_client'
    | 'invalid_address'
    | 'invalid_phone'
    | 'out_of_stock'
    | 'fraud_suspected'
    | 'agent_error'
    | 'other';

export type OrderReturnReason =
    | 'client_refused'
    | 'client_unreachable_at_delivery'
    | 'wrong_address'
    | 'payment_issue'
    | 'damaged_in_transit'
    | 'other';

export type OrderStatusEvent = {
    id: number;
    order_id: number;
    from_status: string | null;
    to_status: string;
    note: string | null;
    created_at: string | null;
    changed_by_user?: { id: number; name: string } | null;
};

export type OrderItem = {
    id: number;
    order_id: number;
    product_id: number | null;
    product_variant_id: number | null;
    product_name_snapshot: string;
    sku_snapshot: string | null;
    quantity: number;
    unit_price: string;
    product?: {
        id: number;
        name: string;
        thumbnail: string | null;
        public_url: string | null;
        inventory_quantity?: number | null;
    } | null;
    /** On the full detail (OrderController::show): the chosen options. */
    variant?: {
        id: number;
        inventory_quantity?: number | null;
        option_values?: {
            id: number;
            value: string;
            option?: { id: number; name: string } | null;
        }[];
    } | null;
};

/** One step of the parcel's journey as the courier reported it. */
export type CourierTrackingEvent = {
    id: number;
    status: string;
    delivery_status: OrderDeliveryStatus | null;
    payment_state: string | null;
    happened_at: string | null;
};

/** Another order from the same phone, as OrderController::show lists it on a duplicate. */
export type SamePhoneOrder = {
    id: number;
    reference: string | null;
    total_amount: string;
    confirmation_status: OrderConfirmationStatus;
    delivery_status: OrderDeliveryStatus | null;
    ordered_at: string | null;
    created_at: string;
    store?: { id: number; name: string } | null;
    assigned_agent?: { id: number; name: string } | null;
};

export type Order = {
    id: number;
    reference: string | null;
    business_id: number;
    store_id: number | null;
    store?: {
        id: number;
        name: string;
        platform?: { id: number; name: string } | null;
    } | null;
    source_platform: string;
    /** The order's own id on the store's side (a number, or a Shopify global id). */
    external_order_id?: string | null;
    customer_ip_address?: string | null;
    assigned_agent_id: number | null;
    assigned_agent?: {
        id: number;
        name: string;
        avatar?: string | null;
    } | null;
    customer_name?: string;
    customer_phone?: string;
    customer_address?: string;
    customer_city: string | null;
    /** A second number to reach the customer on, taken on the call. */
    customer_phone_secondary?: string | null;
    preferred_delivery_time?: 'morning' | 'afternoon' | 'evening' | null;
    /** When to ring again, while the order waits on a callback or follow-up. */
    callback_at?: string | null;
    /** On the full detail: calls that reached nobody, from the status history. */
    call_attempts?: {
        count: number;
        last_status: string | null;
        last_at: string | null;
    };
    /** On the full detail: what became of this phone's other orders. */
    customer_history?: {
        total: number;
        delivered: number;
        refused: number;
        cancelled: number;
        open: number;
    } | null;
    items?: OrderItem[];
    total_amount: string;
    /** Signed change a confirmation agent made to the items total; null when untouched. */
    upsell_amount: string | null;
    delivery_cost: string | null;
    returned_cost: string | null;
    refused_cost: string | null;
    confirmation_status: OrderConfirmationStatus;
    delivery_status: OrderDeliveryStatus | null;
    cancellation_reason_code: OrderCancelReason | null;
    return_reason_code: OrderReturnReason | null;
    notes: string | null;
    status_events?: OrderStatusEvent[];
    /** Only on a duplicate's full detail (OrderController::show). */
    same_phone_orders?: SamePhoneOrder[];
    /** On the full detail: the courier's own tracking steps, oldest first. */
    courier_tracking_events?: CourierTrackingEvent[];
    is_duplicate_flagged: boolean;
    is_blacklist_flagged: boolean;
    is_test: boolean;
    courier_tracking_number: string | null;
    courier_slug: string | null;
    delivery_driver_name: string | null;
    delivery_driver_phone: string | null;
    shipped_at: string | null;
    delivery_account_id: number | null;
    delivery_account?: {
        id: number;
        label: string;
        courier?: { id: number; name: string; slug: string } | null;
    } | null;
    /** Own delivery: the delivery guy carrying the parcel (no courier then). */
    delivery_guy?: {
        id: number;
        name: string;
        delivery_city: string | null;
    } | null;
    parcel_note: string | null;
    parcel_nature: string | null;
    parcel_open: boolean | null;
    parcel_fragile: boolean | null;
    parcel_replace: boolean | null;
    parcel_products: { ref: string; qnty: number }[] | null;
    ready_for_pickup_at: string | null;
    return_received_at: string | null;
    ordered_at: string | null;
    created_at: string;
    updated_at: string;
    [key: string]: unknown;
};

/** The admin orders page cards (see OrderController::index). */
export type OrderMetrics = {
    unassigned: number;
    in_progress: number;
    confirmed: number;
    delivered: number;
};

export type OrderFilters = {
    search?: string;
    sort?: string;
    direction?: string;
    per_page?: string;
    confirmation_status?: string;
    delivery_status?: string;
    /** Comma-separated store ids — query-string friendly. */
    store_ids?: string;
    assigned_agent_id?: string;
    date_from?: string;
    date_to?: string;
    bucket?: string;
};

export type OrderQueueBucket =
    'all' | 'new' | 'follow_up' | 'confirmed' | 'shipped';

export type OrderBucketCounts = Record<OrderQueueBucket, number>;

export type ParcelFilters = {
    search?: string;
    sort?: string;
    direction?: string;
    per_page?: string;
    delivery_status?: string;
    /** Comma-separated delivery account ids — query-string friendly. */
    delivery_account_ids?: string;
    /** '1' when the parcels of the business's own delivery guys are wanted. */
    own_delivery?: string;
    date_from?: string;
    date_to?: string;
};

export type PaginationLink = {
    url: string | null;
    label: string;
    active: boolean;
};

export type Paginated<T> = {
    data: T[];
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
    from: number | null;
    to: number | null;
    links: PaginationLink[];
};
