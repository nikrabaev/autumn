import { useQuery } from "@tanstack/react-query";
import { useQueryKeyFactory } from "@/hooks/common/useQueryKeyFactory";
import { useAxiosInstance } from "@/services/useAxiosInstance";

interface PaddleConfig {
	connected: boolean;
	has_api_key: boolean;
	has_sandbox_api_key: boolean;
	has_webhook_secret: boolean;
	has_sandbox_webhook_secret: boolean;
	has_client_token: boolean;
	has_sandbox_client_token: boolean;
}

export const usePaddleConfigQuery = () => {
	const axiosInstance = useAxiosInstance();
	const buildKey = useQueryKeyFactory();

	const fetcher = async () => {
		try {
			const { data }: { data: PaddleConfig } = await axiosInstance.get(
				"/v1/organization/paddle",
			);
			return data;
		} catch {
			return null;
		}
	};

	const { data, isLoading, error, refetch } = useQuery({
		queryKey: buildKey(["paddle"]),
		queryFn: fetcher,
	});

	return {
		paddleConfig: data,
		isLoading,
		error,
		refetch,
	};
};
