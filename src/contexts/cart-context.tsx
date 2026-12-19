import type { CartLine } from '@califnco/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';

import { useAuth } from '@/contexts/auth-context';
import { getCartLines, saveCartLines } from '@/services/firebase/cart';

interface CartContextValue {
  lines: CartLine[];
  isLoading: boolean;
  error: string | null;
  addItem: (productId: string, quantity?: number) => Promise<void>;
  setItemQuantity: (productId: string, quantity: number) => Promise<void>;
  removeItem: (productId: string) => Promise<void>;
}

interface CartState {
  userId: string | null;
  lines: CartLine[];
  error: string | null;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to update your cart.';
}

export function CartProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const [cart, setCart] = useState<CartState>({
    userId: null,
    lines: [],
    error: null,
  });
  const linesRef = useRef<CartLine[]>([]);
  const activeUserIdRef = useRef<string | null>(null);
  const isLoadingRef = useRef(Boolean(user?.uid));
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const userId = user?.uid ?? null;
  const isLoading = Boolean(userId) && cart.userId !== userId;
  const lines = cart.userId === userId ? cart.lines : [];
  const error = cart.userId === userId ? cart.error : null;

  useEffect(() => {
    let active = true;
    const userId = user?.uid ?? null;
    activeUserIdRef.current = userId;
    isLoadingRef.current = Boolean(userId);

    if (!userId) {
      linesRef.current = [];
      return () => {
        active = false;
      };
    }

    void getCartLines(userId)
      .then((savedLines) => {
        if (active) {
          linesRef.current = savedLines;
          setCart({ userId, lines: savedLines, error: null });
          isLoadingRef.current = false;
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          linesRef.current = [];
          setCart({ userId, lines: [], error: errorMessage(loadError) });
          isLoadingRef.current = false;
        }
      });

    return () => {
      active = false;
    };
  }, [user?.uid]);

  const updateLines = useCallback(
    (update: (current: readonly CartLine[]) => CartLine[]) => {
      const userId = activeUserIdRef.current;
      if (!userId) {
        return Promise.reject(new Error('Sign in before updating your cart.'));
      }
      if (isLoadingRef.current) {
        return Promise.reject(new Error('Your saved cart is still loading. Try again shortly.'));
      }

      const operation = writeQueueRef.current.then(async () => {
        if (activeUserIdRef.current !== userId) {
          throw new Error('Your account changed before the cart could be updated.');
        }
        const previousLines = linesRef.current;
        const nextLines = update(previousLines);
        if (nextLines === previousLines) {
          return;
        }
        linesRef.current = nextLines;
        setCart({ userId, lines: nextLines, error: null });

        try {
          await saveCartLines(userId, nextLines);
        } catch (saveError) {
          if (activeUserIdRef.current === userId) {
            linesRef.current = previousLines;
            setCart({ userId, lines: previousLines, error: errorMessage(saveError) });
          }
          throw saveError;
        }
      });
      writeQueueRef.current = operation.catch(() => undefined);
      return operation;
    },
    []
  );

  const addItem = useCallback(
    (productId: string, quantity = 1) =>
      updateLines((current) => {
        const existing = current.find((line) => line.productId === productId);
        if (existing) {
          return current.map((line) =>
            line.productId === productId
              ? { ...line, quantity: line.quantity + quantity }
              : line
          );
        }
        return [...current, { productId, quantity }];
      }),
    [updateLines]
  );

  const setItemQuantity = useCallback(
    (productId: string, quantity: number) =>
      updateLines((current) =>
        quantity < 1
          ? current.filter((line) => line.productId !== productId)
          : current.map((line) =>
              line.productId === productId ? { ...line, quantity } : line
            )
      ),
    [updateLines]
  );

  const removeItem = useCallback(
    (productId: string) =>
      updateLines((current) => current.filter((line) => line.productId !== productId)),
    [updateLines]
  );

  return (
    <CartContext.Provider
      value={{ lines, isLoading, error, addItem, setItemQuantity, removeItem }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider.');
  }
  return context;
}
