import { InMemoryServerEventBus, type ServerEventBus } from "@modelcontextprotocol/server";

/**
 * Bildirim dinlemeye başlayan istemciye araç listesinin değiştiğini bir kez söyler.
 *
 * Araçlar yalnızca yeni sürüm yayınlanınca değişir, o anda da dinleyen kimse kalmaz: süreç kapanmış, akışlar kopmuştur.
 * Akışı yeniden açan istemcinin elindeki liste eski sürümden kalmış olabilir ve hangisi olduğu bilinemez; bu yüzden
 * her yeni akışa söylenir. SDK dinleyiciyi buraya akışın onayını yazdıktan sonra ekler, istemediği bildirimi de süzer.
 */
export function createListChanges(): ServerEventBus {
  const bus = new InMemoryServerEventBus();
  return {
    publish: (event) => bus.publish(event),
    subscribe(listener) {
      const unsubscribe = bus.subscribe(listener);
      let open = true;
      // SDK akışın kurulumunu bitirsin; o arada kapanmış akışa yazılmaz.
      queueMicrotask(() => open && listener({ kind: "tools_list_changed" }));
      return () => {
        open = false;
        unsubscribe();
      };
    },
  };
}
