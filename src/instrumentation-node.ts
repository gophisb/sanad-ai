/** Node.js-only instrumentation entry. Keep Node built-ins and database imports behind this runtime boundary. */
export { runBootChecks } from "@/lib/boot";
