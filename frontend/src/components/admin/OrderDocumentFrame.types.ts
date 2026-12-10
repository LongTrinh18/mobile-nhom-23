import type { OrderPrintDocument } from '../../types/order-documents';
export type OrderDocumentFrameHandle = { print: (document: OrderPrintDocument) => Promise<void> };
export type OrderDocumentFrameProps = { document: OrderPrintDocument };
