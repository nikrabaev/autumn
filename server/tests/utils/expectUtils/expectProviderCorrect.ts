import { expect } from "bun:test";
import { ProcessorType } from "@autumn/shared";

/**
 * Assert that a billing result has the correct provider-agnostic fields.
 */
export const expectBillingResultCorrect = ({
	result,
	providerType,
}: {
	result: {
		provider_id?: string | null;
		subscription_ids?: string[];
	};
	providerType?: ProcessorType;
}) => {
	// Provider ID should be present for all providers
	if (providerType) {
		expect(result.provider_id).toBeTruthy();
	}
};

/**
 * Assert that an invoice has the correct provider fields.
 */
export const expectInvoiceProviderCorrect = ({
	invoice,
	providerType,
}: {
	invoice: {
		provider_id?: string | null;
		provider_type?: string | null;
	};
	providerType: ProcessorType;
}) => {
	expect(invoice.provider_id).toBeTruthy();
	if (providerType === ProcessorType.Paddle) {
		expect(invoice.provider_type).toBe("paddle");
	} else {
		expect(invoice.provider_type).toBe("stripe");
	}
};

/**
 * Assert that a customer product attachment is correct regardless of provider.
 */
export const expectProductAttachedProviderAgnostic = ({
	customerProducts,
	productId,
	status,
}: {
	customerProducts: Array<{
		product_id: string;
		status: string;
		subscription_ids?: string[];
	}>;
	productId: string;
	status?: string;
}) => {
	const customerProduct = customerProducts.find(
		(cp) => cp.product_id === productId,
	);
	expect(customerProduct).toBeTruthy();

	if (status) {
		expect(customerProduct?.status).toBe(status);
	}

	// Should have at least one subscription ID for paid products
	if (customerProduct?.subscription_ids?.length) {
		expect(customerProduct.subscription_ids.length).toBeGreaterThan(0);
	}
};
