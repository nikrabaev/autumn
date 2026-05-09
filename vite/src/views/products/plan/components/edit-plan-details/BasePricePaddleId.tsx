import { isPriceItem, type ProductItem } from "@autumn/shared";
import { FormLabel } from "@/components/v2/form/FormLabel";
import { useProduct } from "@/components/v2/inline-custom-plan-editor/PlanEditorContext";
import { Input } from "@/components/v2/inputs/Input";
import { useOrg } from "@/hooks/common/useOrg";
import { shouldShowPaddlePriceId } from "@/views/products/plan/utils/shouldShowPaddlePriceId";

export const BasePricePaddleId = () => {
	const { org } = useOrg();
	const { product, setProduct } = useProduct();

	if (!shouldShowPaddlePriceId({ org })) return null;
	if (!product.items) return null;

	const basePriceIndex = product.items.findIndex((item: ProductItem) =>
		isPriceItem(item),
	);
	if (basePriceIndex === -1) return null;

	const basePriceItem = product.items[basePriceIndex];
	const currentValue =
		(basePriceItem.price_config as { paddle_price_id?: string } | undefined)
			?.paddle_price_id ?? "";

	const handleChange = (value: string) => {
		const newItems = [...product.items];
		const previousConfig =
			(newItems[basePriceIndex].price_config as Record<string, unknown>) ?? {};
		newItems[basePriceIndex] = {
			...newItems[basePriceIndex],
			price_config: {
				...previousConfig,
				paddle_price_id: value || undefined,
			},
		};
		setProduct({ ...product, items: newItems });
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
