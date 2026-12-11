import { forwardRef, useImperativeHandle } from 'react';
import { Text } from '../ui/Text';
import type { OrderDocumentFrameHandle, OrderDocumentFrameProps } from './OrderDocumentFrame.types';

export const OrderDocumentFrame = forwardRef<OrderDocumentFrameHandle, OrderDocumentFrameProps>(function OrderDocumentFrame(_props, ref) {
  useImperativeHandle(ref, () => ({ print: async () => { throw new Error('PRINT_WEB_ONLY'); } }), []);
  return <Text>Mở trang quản trị trên trình duyệt để xem trước, in hoặc lưu PDF.</Text>;
});
