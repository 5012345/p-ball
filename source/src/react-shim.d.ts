// 이 작업 환경에는 @types/react 가 없어, 앱에서 쓰는 API만 최소한으로 선언합니다.
// (인터넷이 되는 환경에서는 `npm i -D @types/react @types/react-dom` 후 이 파일을 지워도 됩니다.)
declare module 'react' {
  export type ReactNode = any;
  export type SetState<S> = (v: S | ((prev: S) => S)) => void;
  export function useState<S>(init: S | (() => S)): [S, SetState<S>];
  export function useEffect(fn: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useRef<T>(init: T): { current: T };
  export function useMemo<T>(fn: () => T, deps: readonly unknown[]): T;
  export function useCallback<T extends (...args: any[]) => any>(fn: T, deps: readonly unknown[]): T;
  export const Fragment: any;
  export const StrictMode: any;
}

declare module 'react-dom/client' {
  export function createRoot(el: Element): { render(node: any): void };
}

declare module 'react/jsx-runtime' {
  export const jsx: any;
  export const jsxs: any;
  export const Fragment: any;
  export namespace JSX {
    type Element = any;
    interface IntrinsicElements {
      [tag: string]: any;
    }
    interface IntrinsicAttributes {
      key?: string | number;
    }
    interface ElementChildrenAttribute {
      children: {};
    }
  }
}
