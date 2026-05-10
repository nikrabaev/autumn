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
import {
	type BillingProvider,
	getBillingProviderSelectorState,
} from "./getBillingProviderSelectorState";

export const BillingProviderSelector = () => {
	const { org, mutate } = useOrg();
	const axiosInstance = useAxiosInstance();
	const [saving, setSaving] = useState(false);

	if (!org) return null;

	const { current, disabled, options, hint } = getBillingProviderSelectorState({
		org,
	});

	const handleChange = async (next: string) => {
		if (next === current) return;
		setSaving(true);
		try {
			await axiosInstance.post("/v1/organization/billing_provider", {
				provider: next,
			});
			await mutate();
			const label = options.find((o) => o.value === next)?.label ?? next;
			toast.success(`Active billing provider: ${label}`);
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
			<CardContent className="flex flex-col gap-2">
				<Select
					value={current}
					onValueChange={(v) => handleChange(v as BillingProvider)}
					disabled={saving || disabled}
				>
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
								{opt.label}
								{!opt.connected && " (not connected)"}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{hint && <p className="text-sm text-t3">{hint}</p>}
			</CardContent>
		</Card>
	);
};
