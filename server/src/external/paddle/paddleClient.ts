import type {
	AppEnv,
	Organization,
	PaddleProcessorConfig,
} from "@autumn/shared";
import { Environment, Paddle } from "@paddle/paddle-node-sdk";

export const createPaddleClient = ({
	organization,
	env,
}: {
	organization: Organization;
	env: AppEnv;
}): Paddle => {
	const paddleConfig = organization.paddle_config as
		| PaddleProcessorConfig
		| undefined;

	if (!paddleConfig) throw new Error("Paddle is not configured for this org");

	const isSandbox = env === "sandbox";
	const apiKey = isSandbox
		? (paddleConfig.sandbox_api_key ?? paddleConfig.api_key)
		: paddleConfig.api_key;

	return new Paddle(apiKey, {
		environment: isSandbox ? Environment.sandbox : Environment.production,
	});
};

export const getPaddleWebhookSecret = ({
	organization,
	env,
}: {
	organization: Organization;
	env: AppEnv;
}): string => {
	const paddleConfig = organization.paddle_config as
		| PaddleProcessorConfig
		| undefined;

	if (!paddleConfig) throw new Error("Paddle is not configured for this org");

	const isSandbox = env === "sandbox";
	return isSandbox
		? (paddleConfig.sandbox_webhook_secret ?? paddleConfig.webhook_secret)
		: paddleConfig.webhook_secret;
};
