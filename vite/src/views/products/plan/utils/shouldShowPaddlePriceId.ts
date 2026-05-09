import { type FrontendOrg, ProcessorType } from "@autumn/shared";

/** UI gating: render Paddle price ID inputs only on Paddle orgs. */
export const shouldShowPaddlePriceId = ({
	org,
}: {
	org: FrontendOrg | undefined;
}): boolean => {
	return org?.billing_provider === ProcessorType.Paddle;
};
