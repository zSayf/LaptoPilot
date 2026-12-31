import { productSearchResponse } from '../../server/productSearch';

export const onRequest = ({ request }: { request: Request }): Promise<Response> => productSearchResponse(request);
