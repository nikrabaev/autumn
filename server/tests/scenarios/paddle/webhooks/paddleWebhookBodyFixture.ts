/**
 * Minimal valid Paddle subscription.created event body, JSON-serialized.
 * Only fields the SDK's `fromJson` switch reads are required; the rest of
 * the entity is permissive. Tests only assert the eventType/notificationId.
 */
export const buildSubscriptionCreatedRawBody = ({
	notificationId = "ntf_test_01",
	subscriptionId = "sub_test_01",
	customerId = "ctm_test_01",
	occurredAt = new Date().toISOString(),
}: {
	notificationId?: string;
	subscriptionId?: string;
	customerId?: string;
	occurredAt?: string;
} = {}): string =>
	JSON.stringify({
		event_id: "evt_test_01",
		event_type: "subscription.created",
		occurred_at: occurredAt,
		notification_id: notificationId,
		data: {
			id: subscriptionId,
			customer_id: customerId,
			status: "active",
			items: [],
			currency_code: "USD",
			collection_mode: "automatic",
			billing_cycle: { interval: "month", frequency: 1 },
			created_at: occurredAt,
			updated_at: occurredAt,
		},
	});
