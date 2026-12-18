import { Link, useLocation } from "react-router-dom";
import { buildPagePath } from "../utils/pagePath";

export default function PagePath() {
  const location = useLocation();
  const crumbs = buildPagePath(location.pathname, location.search);
  if (!crumbs.length) return null;

  return (
    <nav
      aria-label="Page path"
      className="border-b border-slate-200 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900 sm:px-4"
    >
      <ol className="flex flex-wrap items-center gap-1 text-sm">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          const quiet = last || !crumb.to;
          return (
            <li key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1">
              {index > 0 && (
                <svg className="h-3.5 w-3.5 shrink-0 text-slate-300 dark:text-gray-600" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fillRule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clipRule="evenodd" />
                </svg>
              )}
              {quiet ? (
                <span className="truncate rounded-full bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white shadow-sm">
                  {crumb.label}
                </span>
              ) : (
                <Link
                  to={crumb.to}
                  title={`Jump back to ${crumb.label}`}
                  className="truncate rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 transition hover:border-blue-400 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200 dark:hover:bg-blue-900/60"
                >
                  {crumb.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
