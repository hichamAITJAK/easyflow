import { useForm } from '@inertiajs/react';
import DeliveryCourrierConnectionController from '@/actions/App/Http/Controllers/DeliveryCouriers/DeliveryCourrierConnectionController';
import { PriceInput } from '@/components/delivery-couriers/price-input';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Field,
    FieldDescription,
    FieldError,
    FieldGroup,
    FieldLabel,
} from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { useTranslation } from '@/hooks/use-translation';
import type { DeliveryAccount } from '@/types';

const asText = (value: number | null | undefined) =>
    value === null || value === undefined ? '' : String(value);

/**
 * The business's own prices on one courier account.
 *
 * Mount it with `key={account.id}`: the form starts from the account it
 * was opened for, so a second account must not inherit the first one's
 * unsaved typing.
 */
export function TariffDialog({
    open,
    onOpenChange,
    account,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    account: DeliveryAccount;
}) {
    const { t } = useTranslation();

    const form = useForm({
        max_delivery: asText(account.tariff?.max_delivery),
        refused: asText(account.tariff?.refused),
    });

    const courierName = account.courier?.name ?? t('this courier');

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <form
                    className="space-y-6"
                    onSubmit={(event) => {
                        event.preventDefault();
                        form.put(
                            DeliveryCourrierConnectionController.updateTariff(
                                account.id,
                            ).url,
                            {
                                preserveScroll: true,
                                onSuccess: () => onOpenChange(false),
                            },
                        );
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>
                            {t('Delivery prices — :label', {
                                label: account.label,
                            })}
                        </DialogTitle>
                        <DialogDescription>
                            {t(
                                'What :name charges you. The cost of a parcel is saved when it is delivered or refused. Leave a price empty if you have none of your own.',
                                { name: courierName },
                            )}
                        </DialogDescription>
                    </DialogHeader>

                    <FieldGroup>
                        <Field>
                            <FieldLabel htmlFor="tariff_max_delivery">
                                {t('Maximum delivery price')}
                            </FieldLabel>
                            <PriceInput
                                id="tariff_max_delivery"
                                value={form.data.max_delivery}
                                onChange={(event) =>
                                    form.setData(
                                        'max_delivery',
                                        event.target.value,
                                    )
                                }
                                autoFocus
                            />
                            <FieldDescription>
                                {t(
                                    "The most a delivered parcel costs you. A city where :name's own price is lower keeps the lower price.",
                                    { name: courierName },
                                )}
                            </FieldDescription>
                            <FieldError>{form.errors.max_delivery}</FieldError>
                        </Field>

                        <Field>
                            <FieldLabel htmlFor="tariff_refused">
                                {t('Refused parcel price')}
                            </FieldLabel>
                            <PriceInput
                                id="tariff_refused"
                                value={form.data.refused}
                                onChange={(event) =>
                                    form.setData('refused', event.target.value)
                                }
                            />
                            <FieldDescription>
                                {t(
                                    'What a parcel the customer refused costs you. Returned and cancelled parcels cost nothing.',
                                )}
                            </FieldDescription>
                            <FieldError>{form.errors.refused}</FieldError>
                        </Field>
                    </FieldGroup>

                    <DialogFooter>
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => onOpenChange(false)}
                            disabled={form.processing}
                        >
                            {t('Cancel')}
                        </Button>
                        <Button type="submit" disabled={form.processing}>
                            {form.processing && <Spinner />}
                            {t('Save')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
