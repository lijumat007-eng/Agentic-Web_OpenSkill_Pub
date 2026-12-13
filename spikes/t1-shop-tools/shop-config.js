// The one shop this spike binds. In the real site this comes from discovery + validation.
// The shop is on a different host name (localhost) from this page (127.0.0.1), so a key
// the runtime mirrors into a loopback cookie for 127.0.0.1 can never be sent to it.
export const SHOP = {
  origin: "http://localhost:8090",
  label: "Fresh Fruits Kochi (demo)",
  catalogUrl: "http://localhost:8090/catalog.json",
  orderUrl: "http://localhost:8090/order",
};
