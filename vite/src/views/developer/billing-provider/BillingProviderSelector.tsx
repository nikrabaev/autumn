import { useState } from "react";
import { toast } from "sonner";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/v2/cards/Card";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/v2/selects/Select";
import { useOrg } from "@/hooks/common/useOrg";
import { useAxiosInstance } from "@/services/useAxiosInstance";
import { getBackendErr } from "@/utils/genUtils";

type Provider = "stripe" | "paddle";

const PROVIDER_LABELS: Record<Provider, string> = {
	stripe: "Stripe",
	paddle: "Paddle",
};

export const BillingProviderSelector = () => {
	const { org, mutate } = useOrg();
	const axiosInstance = useAxiosInstance();
	const [saving, setSaving] = useState(false);

	if (!org) return null;

	const current = (org.billing_provider as Provider | null) ?? "stripe";

	const options: { value: Provider; connected: boolean }[] = [
		{ value: "stripe", connected: org.stripe_connected ?? false },
		{ value: "paddle", connected: org.paddle_connected ?? false },
	];

	const connectedCount = options.filter((o) => o.connected).length;
	if (connectedCount < 2) {
		// Selector is only useful when at least two providers are configured.
		// Otherwise the active provider is determined by which one is connected.
		return null;
	}

	const handleChange = async (next: string) => {
		if (next === current) return;
		setSaving(true);
		try {
			await axiosInstance.post("/v1/organization/billing_provider", {
				provider: next,
			});
			await mutate();
			toast.success(`Active billing provider: ${PROVIDER_LABELS[next as Provider]}`);
		} catch (error) {
			toast.error(getBackendErr(error, "Failed to switch billing provider"));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Card className="shadow-none bg-interactive-secondary max-w-[600px]">
			<CardHeader>
				<CardTitle>Active billing provider</CardTitle>
				<CardDescription>
					Determines which provider Autumn uses for new attaches, subscription
					updates, and checkout. You can switch any time without disconnecting
					the other.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<Select value={current} onValueChange={handleChange} disabled={saving}>
					<SelectTrigger className="w-[240px]">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{options.map((opt) => (
							<SelectItem
								key={opt.value}
								value={opt.value}
								disabled={!opt.connected}
							>
								{PROVIDER_LABELS[opt.value]}
								{!opt.connected && " (not connected)"}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</CardContent>
		</Card>
	);
};
