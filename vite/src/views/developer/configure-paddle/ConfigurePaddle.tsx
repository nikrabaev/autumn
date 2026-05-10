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
import {
	buildPaddleConfigPayload,
	type PaddleConfigField,
} from "./buildPaddleConfigPayload";

type DialogState = { field: PaddleConfigField; value: string } | null;

export const ConfigurePaddle = () => {
	const { paddleConfig, isLoading, refetch } = usePaddleConfigQuery();
	const axiosInstance = useAxiosInstance();
	const env = useEnv();

	const [dialog, setDialog] = useState<DialogState>(null);
	const [saving, setSaving] = useState(false);

	const isLive = env === "live";
	const dashboardUrl = isLive
		? "https://vendors.paddle.com"
		: "https://sandbox-vendors.paddle.com";

	const has = {
		api_key: isLive
			? paddleConfig?.has_api_key
			: paddleConfig?.has_sandbox_api_key,
		webhook_secret: isLive
			? paddleConfig?.has_webhook_secret
			: paddleConfig?.has_sandbox_webhook_secret,
		client_token: isLive
			? paddleConfig?.has_client_token
			: paddleConfig?.has_sandbox_client_token,
	} as const;

	const labelFor = (field: PaddleConfigField) => {
		const sandboxPrefix = isLive ? "" : "Sandbox ";
		return field === "api_key"
			? `${sandboxPrefix}API Key`
			: field === "webhook_secret"
				? `${sandboxPrefix}Webhook Secret`
				: `${sandboxPrefix}Client Token`;
	};

	const placeholderFor = (field: PaddleConfigField) =>
		field === "api_key"
			? "pdl_..."
			: field === "webhook_secret"
				? "pdl_ntfset_..."
				: isLive
					? "live_..."
					: "test_...";

	const dialogDescription = (field: PaddleConfigField) => {
		if (field === "client_token") {
			return (
				<>
					Enter the {isLive ? "live" : "sandbox"} client-side token from the{" "}
					<a
						href={`${dashboardUrl}/authentication`}
						target="_blank"
						rel="noopener noreferrer"
						className="underline text-primary"
					>
						Paddle dashboard
					</a>
					. This is the public token used by @paddle/paddle-js in the browser.
					It is NOT your API key.
				</>
			);
		}
		if (field === "webhook_secret") {
			return (
				<>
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
				</>
			);
		}
		return (
			<>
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
			</>
		);
	};

	const handleSave = async () => {
		if (!dialog || !dialog.value.trim()) return;
		setSaving(true);
		try {
			const payload = buildPaddleConfigPayload({
				field: dialog.field,
				isLive,
				value: dialog.value,
			});
			await axiosInstance.post("/v1/organization/paddle", payload);
			await refetch();
			setDialog(null);
			toast.success(`${labelFor(dialog.field)} saved`);
		} catch (error) {
			toast.error(
				getBackendErr(error, `Failed to save ${labelFor(dialog.field)}`),
			);
		} finally {
			setSaving(false);
		}
	};

	if (isLoading) return <LoadingScreen />;

	const statusDescription = paddleConfig?.connected
		? "Your Paddle account is connected."
		: "Connect your Paddle account to start accepting payments via Paddle.";

	const fields: PaddleConfigField[] = [
		"api_key",
		"webhook_secret",
		"client_token",
	];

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
						{fields.map((field) => (
							<div key={field} className="flex flex-col gap-1">
								<FormLabel>
									<span className="text-t2">{labelFor(field)}</span>
								</FormLabel>
								<div className="flex items-center gap-2">
									<span className="text-sm text-t3">
										{has[field] ? "Configured" : "Not configured"}
									</span>
									<Button
										variant="secondary"
										size="sm"
										onClick={() => setDialog({ field, value: "" })}
									>
										{has[field] ? "Update" : "Add"}
									</Button>
								</div>
							</div>
						))}
					</CardContent>
				</Card>
			</div>

			<Dialog
				open={dialog !== null}
				onOpenChange={(open) => !open && setDialog(null)}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>
							{dialog ? `Paddle ${labelFor(dialog.field)}` : ""}
						</DialogTitle>
						<DialogDescription>
							{dialog ? dialogDescription(dialog.field) : null}
						</DialogDescription>
					</DialogHeader>
					<Input
						value={dialog?.value ?? ""}
						onChange={(e) =>
							setDialog((prev) =>
								prev ? { ...prev, value: e.target.value } : prev,
							)
						}
						placeholder={dialog ? placeholderFor(dialog.field) : ""}
						type={dialog?.field === "client_token" ? "text" : "password"}
					/>
					<DialogFooter>
						<Button
							variant="primary"
							onClick={handleSave}
							isLoading={saving}
							disabled={!dialog?.value.trim()}
						>
							Save
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
};
