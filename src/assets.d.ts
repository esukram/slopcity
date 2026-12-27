declare module "*.css";
declare module "*.html" {
  const page: Bun.HTMLBundle;
  export default page;
}
