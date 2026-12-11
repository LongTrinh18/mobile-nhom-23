import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { renderOrderDocumentHtml } from '../../services/order-documents';
import type { OrderDocumentFrameHandle, OrderDocumentFrameProps } from './OrderDocumentFrame.types';

export const OrderDocumentFrame = forwardRef<OrderDocumentFrameHandle, OrderDocumentFrameProps>(function OrderDocumentFrame({ document: initial }, ref) {
  const frame = useRef<HTMLIFrameElement | null>(null), serial = useRef(0);
  const [display, setDisplay] = useState(() => ({ html: renderOrderDocumentHtml(initial), serial: 0 }));
  const pending = useRef<{ serial: number; resolve: () => void; reject: (reason: Error) => void; timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => () => {
    const current = pending.current; pending.current = null;
    if (current) { clearTimeout(current.timer); current.reject(new Error('PRINT_CANCELLED')); }
  }, []);
  useImperativeHandle(ref, () => ({
    print: async document => {
      if (pending.current) throw new Error('PRINT_BUSY');
      const html = renderOrderDocumentHtml(document), next = ++serial.current;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => { if (pending.current?.serial === next) pending.current = null; reject(new Error('PRINT_NOT_READY')); }, 15000);
        pending.current = { serial: next, resolve, reject, timer };
        setDisplay({ html, serial: next });
      });
    },
  }), []);
  async function loaded(target: HTMLIFrameElement, version: number) {
    const ticket = pending.current;
    try {
      await target.contentDocument?.fonts.ready;
      if (target !== frame.current || !target.isConnected) return;
      const height = target.contentDocument?.documentElement.scrollHeight || 760;
      target.style.height = Math.min(1800, Math.max(760, height + 24)) + 'px';
      if (!ticket || ticket.serial !== version || pending.current !== ticket) return;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (target !== frame.current || pending.current !== ticket || !target.isConnected) return;
      const printWindow = target.contentWindow;
      if (!printWindow || typeof printWindow.print !== 'function') throw new Error('PRINT_UNAVAILABLE');
      printWindow.print();
      if (pending.current === ticket) { clearTimeout(ticket.timer); pending.current = null; ticket.resolve(); }
    } catch (error) {
      if (ticket && pending.current === ticket) {
        clearTimeout(ticket.timer); pending.current = null;
        ticket.reject(error instanceof Error ? error : new Error('PRINT_UNAVAILABLE'));
      }
    }
  }
  return <iframe key={display.serial} ref={frame} title="Xem trước chứng từ" sandbox="allow-same-origin allow-modals" srcDoc={display.html}
    onLoad={event => { void loaded(event.currentTarget, display.serial); }}
    style={{ width: '100%', height: 900, border: '1px solid #E0E6F0', borderRadius: 10, background: '#fff' }} />;
});
