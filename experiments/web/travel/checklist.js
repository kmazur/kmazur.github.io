const STORAGE_KEY = "travel-packing-checklist-v2";

export function parseItems(dataset) {
    if (!Array.isArray(dataset?.items) || !dataset.items.length) {
        throw new Error("Missing checklist items");
    }
    const ids = new Set();
    return dataset.items.map(({ id, name, category, qty, note, tags }) => {
        if (typeof id !== "string" || !id.trim() || ids.has(id) || typeof name !== "string" || !name.trim()) {
            throw new Error("Each packing item needs a unique ID and a name");
        }
        ids.add(id);
        return {
            id, name,
            category: String(category || "Other"),
            qty: String(qty ?? ""),
            note: String(note ?? ""),
            tags: Array.isArray(tags) ? tags.filter(tag => typeof tag === "string") : [],
        };
    });
}

export function readChecks(storage, items) {
    for (const key of [STORAGE_KEY, "travel-packing-checklist-v1"]) {
        const raw = storage.getItem(key);
        if (!raw) continue;
        try {
            const saved = JSON.parse(raw)?.checked?.items;
            if (saved && typeof saved === "object" && !Array.isArray(saved)) {
                return new Set(items.filter(item => saved[item.id] === true).map(item => item.id));
            }
        } catch {
            // A damaged record should not prevent loading an older, readable checklist.
        }
    }
    return new Set();
}

export function saveChecks(storage, checked) {
    const items = Object.fromEntries([...checked].map(id => [id, true]));
    storage.setItem(STORAGE_KEY, JSON.stringify({ checked: { items } }));
}

export function checklistText(items, checked) {
    const packed = [];
    const remaining = [];
    for (const { id, name, qty } of items) {
        const label = name + (qty ? ` (${qty})` : "");
        if (checked.has(id)) packed.push(`  [x] ${label}`);
        else remaining.push(`  [ ] ${label}`);
    }
    return ["Packing Checklist", "", "Packed:", packed.join("\n") || "  (none)",
        "", "Remaining:", remaining.join("\n") || "  (none)"].join("\n");
}
