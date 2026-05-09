import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/v2/buttons/Button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/v2/cards/Card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/v2/dialogs/Dialog";
import { FormLabel } from "@/components/v2/form/FormLabel";
import { Input } from "@/components/v2/inputs/Input";
import { usePaddleConfigQuery } from "@/hooks/queries/usePaddleConfigQuery";
import { useAxiosInstance } from "@/services/useAxiosInstance";
import { useEnv } from "@/utils/envUtils";
import { getBackendErr } from "@/utils/genUtils";
import LoadingScreen from "@/views/general/LoadingScreen";

export const ConfigurePaddle = () => {
	const { paddleConfig, isLoading, refetch } = usePaddleConfigQuery();
	const axiosInstance = useAxiosInstance();
	const env = useEnv();

	const [showApiKeyDialog, setShowApiKeyDialog] = useState(false);
	const [showWebhookSecretDialog, setShowWebhookSecretDialog] = useState(false);
	const [apiKeyInput, setApiKeyInput] = useState("");
	const [webhookSecretInput, setWebhookSecretInput] = useState("");
	const [saving, setSaving] = useState(false);

	const isLive = env === "live";
	const dashboardUrl = isLive
		? "https://vendors.paddle.com"
		: "https://sandbox-vendors.paddle.com";

	const hasApiKey = isLive
		? paddleConfig?.has_api_key
		: paddleConfig?.has_sandbox_api_key;

	const hasWebhookSecret = isLive
		? paddleConfig?.has_webhook_secret
		: paddleConfig?.has_sandbox_webhook_secret;

	const handleSaveApiKey = async () => {
		if (!apiKeyInput.trim()) return;

		setSaving(true);
		try {
			const payload = isLive
				? { api_key: apiKeyInput }
				: { sandbox_api_key: apiKeyInput };

			await axiosInstance.post("/v1/organization/paddle", payload);
			await refetch();
			setShowApiKeyDialog(false);
			setApiKeyInput("");
			toast.success("Paddle API key saved");
		} catch (error) {
			toast.error(getBackendErr(error, "Failed to save API key"));
		} finally {
			setSaving(false);
		}
	};

	const handleSaveWebhookSecret = async () => {
		if (!webhookSecretInput.trim()) return;

		setSaving(true);
		try {
			const payload = isLive
				? { webhook_secret: webhookSecretInput }
				: { sandbox_webhook_secret: webhookSecretInput };

			await axiosInstance.post("/v1/organization/paddle", payload);
			await refetch();
			setShowWebhookSecretDialog(false);
			setWebhookSecretInput("");
			toast.success("Webhook secret saved");
		} catch (error) {
			toast.error(getBackendErr(error, "Failed to save webhook secret"));
		} finally {
			setSaving(false);
		}
	};

	if (isLoading) return <LoadingScreen />;

	const statusDescription = paddleConfig?.connected
		? "Your Paddle account is connected."
		: "Connect your Paddle account to start accepting payments via Paddle.";

	return (
		<div className="flex flex-col gap-4">
			<div className="max-w-[600px] flex flex-col gap-4">
				<Card className="shadow-none bg-interactive-secondary">
					<CardHeader>
						<CardTitle>Connect your Paddle account</CardTitle>
						<CardDescription>
							{statusDescription}{" "}
							<a
								href={dashboardUrl}
								target="_blank"
								rel="noopener noreferrer"
								className="underline text-primary"
							>
								Visit the Paddle dashboard
							</a>
						</CardDescription>
					</CardHeader>

					<CardContent className="flex flex-col gap-4">
						<div className="flex flex-col gap-1">
							<FormLabel>
								<span className="text-t2">
									{isLive ? "API Key" : "Sandbox API Key"}
								</span>
							</FormLabel>
							<div className="flex items-center gap-2">
								<span className="text-sm text-t3">
									{hasApiKey ? "Configured" : "Not configured"}
								</span>
								<Button
									variant="secondary"
									size="sm"
									onClick={() => setShowApiKeyDialog(true)}
								>
									{hasApiKey ? "Update" : "Add"}
								</Button>
							</div>
						</div>

						<div className="flex flex-col gap-1">
							<FormLabel>
								<span className="text-t2">
									{isLive ? "Webhook Secret" : "Sandbox Webhook Secret"}
								</span>
							</FormLabel>
							<div className="flex items-center gap-2">
								<span className="text-sm text-t3">
									{hasWebhookSecret ? "Configured" : "Not configured"}
								</span>
								<Button
									variant="secondary"
									size="sm"
									onClick={() => setShowWebhookSecretDialog(true)}
								>
									{hasWebhookSecret ? "Update" : "Add"}
								</Button>
							</div>
						</div>
					</CardContent>
				</Card>
			</div>

			<Dialog open={showApiKeyDialog} onOpenChange={setShowApiKeyDialog}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>
							{isLive ? "Paddle API Key" : "Paddle Sandbox API Key"}
						</DialogTitle>
						<DialogDescription>
							Enter your {isLive ? "live" : "sandbox"} API key from the{" "}
							<a
								href={`${dashboardUrl}/authentication`}
								target="_blank"
								rel="noopener noreferrer"
								className="underline text-primary"
							>
								Paddle dashboard
							</a>
							.
						</DialogDescription>
					</DialogHeader>
					<Input
						value={apiKeyInput}
						onChange={(e) => setApiKeyInput(e.target.value)}
						placeholder="pdl_..."
						type="password"
					/>
					<DialogFooter>
						<Button
							variant="primary"
							onClick={handleSaveApiKey}
							isLoading={saving}
							disabled={!apiKeyInput.trim()}
						>
							Save
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog
				open={showWebhookSecretDialog}
				onOpenChange={setShowWebhookSecretDialog}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>
							{isLive
								? "Paddle Webhook Secret"
								: "Paddle Sandbox Webhook Secret"}
						</DialogTitle>
						<DialogDescription>
							Enter the webhook signing secret from your{" "}
							<a
								href={`${dashboardUrl}/notifications`}
								target="_blank"
								rel="noopener noreferrer"
								className="underline text-primary"
							>
								Paddle notification settings
							</a>
							.
						</DialogDescription>
					</DialogHeader>
					<Input
						value={webhookSecretInput}
						onChange={(e) => setWebhookSecretInput(e.target.value)}
						placeholder="pdl_ntfset_..."
						type="password"
					/>
					<DialogFooter>
						<Button
							variant="primary"
							onClick={handleSaveWebhookSecret}
							isLoading={saving}
							disabled={!webhookSecretInput.trim()}
						>
							Save
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
};
