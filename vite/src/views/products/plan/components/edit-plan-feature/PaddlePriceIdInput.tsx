import { FormLabel } from "@/components/v2/form/FormLabel";
import { Input } from "@/components/v2/inputs/Input";
import { useOrg } from "@/hooks/common/useOrg";
import { useProductItemContext } from "@/views/products/product/product-item/ProductItemContext";
import { shouldShowPaddlePriceId } from "@/views/products/plan/utils/shouldShowPaddlePriceId";

export const PaddlePriceIdInput = () => {
	const { org } = useOrg();
	const { item, setItem } = useProductItemContext();

	if (!shouldShowPaddlePriceId({ org })) return null;
	if (!item) return null;

	const currentValue =
		(item.price_config as { paddle_price_id?: string } | undefined)
			?.paddle_price_id ?? "";

	const handleChange = (value: string) => {
		const previousConfig =
			(item.price_config as Record<string, unknown>) ?? {};
		setItem({
			...item,
			price_config: {
				...previousConfig,
				paddle_price_id: value || undefined,
			},
		});
	};

	return (
		<div className="w-full">
			<FormLabel>Paddle Price ID</FormLabel>
			<Input
				placeholder="pri_..."
				value={currentValue}
				onChange={(event) => handleChange(event.target.value)}
			/>
		</div>
	);
};
