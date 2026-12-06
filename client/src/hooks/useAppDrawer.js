import { useSearchParams } from 'react-router-dom';

/** The application detail modal is driven by `?app=<id>`, so it can be linked and survives refresh. */
export function useAppDrawer() {
  const [params, setParams] = useSearchParams();
  const openId = params.get('app');

  const open = (id) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('app', id);
      return next;
    });

  const close = () =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('app');
        return next;
      },
      { replace: true },
    );

  return { openId, open, close };
}
