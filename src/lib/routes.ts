export type AppRoute =
  | 'app'
  | 'map'
  | 'contact'
  | 'signin'
  | 'signup'
  | 'forgot-password'
  | 'reset-password'
  | 'verify-email'
  | 'onboarding'
  | 'profile';

export interface ParsedRoute {
  route: AppRoute;
  token: string | null;
  redirectTo: string | null;
  error: string | null;
}

const PATH_TO_ROUTE: Record<string, AppRoute> = {
  '/': 'app',
  '/map': 'map',
  '/contact': 'contact',
  '/signin': 'signin',
  '/signup': 'signup',
  '/forgot-password': 'forgot-password',
  '/reset-password': 'reset-password',
  '/verify-email': 'verify-email',
  '/onboarding': 'onboarding',
  '/profile': 'profile',
};

const ROUTE_TO_PATH: Record<AppRoute, string> = {
  app: '/',
  map: '/map',
  contact: '/contact',
  signin: '/signin',
  signup: '/signup',
  'forgot-password': '/forgot-password',
  'reset-password': '/reset-password',
  'verify-email': '/verify-email',
  onboarding: '/onboarding',
  profile: '/profile',
};

export function parseLocationRoute(
  pathname = typeof window !== 'undefined' ? window.location.pathname : '/',
  search = typeof window !== 'undefined' ? window.location.search : ''
): ParsedRoute {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const route = PATH_TO_ROUTE[normalized] ?? 'app';
  const params = new URLSearchParams(search);
  const rawRedirect = params.get('redirect');
  const safeRedirect =
    rawRedirect && rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')
      ? rawRedirect
      : null;

  return {
    route,
    token: params.get('token'),
    redirectTo: safeRedirect,
    error: params.get('error'),
  };
}

export function buildRouteUrl(
  route: AppRoute,
  options?: { redirectTo?: string | null; replace?: boolean }
): string {
  const basePath = ROUTE_TO_PATH[route] ?? '/';
  if (options?.redirectTo && options.redirectTo.startsWith('/') && !options.redirectTo.startsWith('//')) {
    return `${basePath}?redirect=${encodeURIComponent(options.redirectTo)}`;
  }
  return basePath;
}

export function isAuthScreenRoute(route: AppRoute): boolean {
  return (
    route === 'signin' ||
    route === 'signup' ||
    route === 'forgot-password' ||
    route === 'reset-password' ||
    route === 'verify-email'
  );
}
