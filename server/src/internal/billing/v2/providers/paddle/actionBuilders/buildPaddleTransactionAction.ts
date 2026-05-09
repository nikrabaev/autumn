import type {
	AutumnBillingPlan,
	BillingContext,
	PaddleTransactionAction,
} from "@autumn/shared";
import type { AutumnContext } from "@/honoUtils/HonoEnv";

export const buildPaddleTransactionAction = ({
	ctx,
	billingContext,
	autumnBillingPlan,
}: {
	ctx: AutumnContext;
	billingContext: BillingContext;
	autumnBillingPlan: AutumnBillingPlan;
}): PaddleTransactionAction | null => {
	// Transaction actions are used for one-off charges (not recurring)
	// In Paddle, one-off charges are handled via transactions
	const { customLineItems } = autumnBillingPlan;

	if (!customLineItems?.length) return null;

	// TODO: Convert custom line items to Paddle transaction items
	// This requires mapping Autumn line items to Paddle price IDs

	return null;
};
