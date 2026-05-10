import type { UpsertPaddleProcessorConfig } from "@autumn/shared";

export type PaddleConfigField = "api_key" | "webhook_secret" | "client_token";

/** Map a (field, env) pair to the right key in the PATCH body. */
export const buildPaddleConfigPayload = ({
	field,
	isLive,
	value,
}: {
	field: PaddleConfigField;
	isLive: boolean;
	value: string;
}): UpsertPaddleProcessorConfig => {
	switch (field) {
		case "api_key":
			return isLive ? { api_key: value } : { sandbox_api_key: value };
		case "webhook_secret":
			return isLive
				? { webhook_secret: value }
				: { sandbox_webhook_secret: value };
		case "client_token":
			return isLive
				? { paddle_client_token: value }
				: { sandbox_paddle_client_token: value };
	}
};
