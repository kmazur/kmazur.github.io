import { checklistText, parseItems, readChecks, saveChecks } from "./checklist.js";

const DATASET_URL = "./data.json";

const TAG_GROUPS = {
    "Gender": ["woman", "man"],
    "Season": ["summer", "winter"],
    "Activity": ["hiking", "beach", "city", "skiing"],
    "Trip": ["international", "business", "swim"],
    "Weather": ["rain", "hot", "cold"],
    "Context": ["daily", "transit", "work", "comfort"],
    "Priority": ["important"],
};

const message = document.querySelector(".state-msg");
const search = document.querySelector(".search-input");
const filters = document.querySelector(".filter-status");
const hidePacked = document.getElementById("hide-packed");
const storage = document.getElementById("storage");
const categoriesList = document.getElementById("categories");
const undo = document.querySelector(".undo");
const activeTags = new Set();

function makeTag(tag, selectable) {
    const element = document.createElement(selectable ? "button" : "span");
    element.className = selectable ? "tag-pill" : "item-tag";
    element.textContent = tag.charAt(0).toUpperCase() + tag.slice(1);
    if (selectable) {
        element.dataset.tag = tag;
        element.setAttribute("aria-pressed", "false");
    }
    return element;
}

function renderFilters(items) {
    const available = new Set(items.flatMap(item => item.tags));
    for (const [label, tags] of Object.entries(TAG_GROUPS)) {
        const choices = tags.filter(tag => available.has(tag));
        if (!choices.length) continue;
        const group = document.createElement("div");
        group.className = "tag-section";
        const title = document.createElement("span");
        title.className = "tag-group-label";
        title.textContent = label;
        const row = document.createElement("div");
        row.className = "tag-row";
        row.append(...choices.map(tag => makeTag(tag, true)));
        group.append(title, row);
        document.querySelector(".filter-options").append(group);
    }
}

function renderGroup(label, items) {
    const section = document.getElementById("category").content.firstElementChild.cloneNode(true);
    section.querySelector(".category-name").textContent = label;
    const list = section.querySelector("ul");
    const header = section.querySelector("button");
    header.addEventListener("click", () => {
        list.hidden = !list.hidden;
        header.setAttribute("aria-expanded", String(!list.hidden));
    });

    const rows = items.sort((a, b) => a.name.localeCompare(b.name, "en")).map(item => {
        const row = document.getElementById("item").content.firstElementChild.cloneNode(true);
        const checkbox = row.querySelector("input");
        checkbox.value = item.id;
        for (const key of ["name", "qty", "note"]) {
            const field = row.querySelector(`.item-${key}`);
            field.textContent = key === "qty" ? "× " + item.qty : item[key];
            field.hidden = !item[key];
        }
        row.querySelector(".item-tags").append(...item.tags.map(tag => makeTag(tag, false)));
        list.append(row);
        const text = [item.name, item.note, ...item.tags].join(" ").toLowerCase();
        return { row, item, checkbox, text };
    });
    categoriesList.append(section);
    return { section, rows };
}

function start(items) {
    const categories = new Map();
    for (const item of items) {
        if (!categories.has(item.category)) categories.set(item.category, []);
        categories.get(item.category).push(item);
    }
    const groups = Array.from(categories, ([label, entries]) => renderGroup(label, entries));
    renderFilters(items);
    const sidebar = matchMedia("(min-width: 901px)");
    const filterBar = document.querySelector(".filter-bar");
    filterBar.open = sidebar.matches;
    sidebar.addEventListener("change", () => { filterBar.open = sidebar.matches; });

    let checked;
    let storageAvailable = true;
    try {
        checked = readChecks(localStorage, items);
    } catch {
        checked = new Set();
        storageAvailable = false;
    }
    let hide = false;

    function update() {
        const query = search.value.trim().toLowerCase();
        let visible = 0;
        for (const { section, rows } of groups) {
            let matches = 0;
            let packed = 0;
            for (const { row, item, checkbox, text } of rows) {
                checkbox.checked = checked.has(item.id);
                const match = text.includes(query) && (!activeTags.size || item.tags.some(tag => activeTags.has(tag)));
                row.hidden = !match || (hide && checkbox.checked);
                if (match) {
                    matches++;
                    if (checkbox.checked) packed++;
                }
                if (!row.hidden) visible++;
            }
            section.classList.toggle("complete", packed === matches);
            section.hidden = hide ? packed === matches : !matches;
            section.querySelector(".category-progress").textContent = packed;
            section.querySelector(".category-total").textContent = matches;
        }

        document.querySelector(".tag-count").textContent = activeTags.size || "";
        filters.hidden = !query && !activeTags.size;
        filters.querySelector("span").textContent = `${visible} ${visible === 1 ? "match" : "matches"}`;
        message.hidden = visible > 0;
        message.textContent = hide && checked.size === items.length ? "All items packed" : "No items match";
        const percent = checked.size / items.length * 100;
        document.querySelector(".progress-fill").style.width = `${percent}%`;
        document.querySelector(".progress-percent").textContent = `${Math.round(percent)}%`;
        document.querySelector(".progress-label").textContent = `${checked.size}/${items.length} packed`;
        storage.textContent = storageAvailable ? "Saved in this browser" : "Browser storage unavailable. Changes last until reload.";
        document.getElementById("clear").disabled = checked.size === 0;
    }

    function persist() {
        try {
            saveChecks(localStorage, checked);
            storageAvailable = true;
        } catch {
            storageAvailable = false;
        }
        update();
    }

    let previousChecks;
    categoriesList.addEventListener("change", ({ target }) => {
        undo.hidden = true;
        if (target.checked) checked.add(target.value);
        else checked.delete(target.value);
        persist();
    });
    document.getElementById("clear").addEventListener("click", () => {
        previousChecks = checked;
        checked = new Set();
        persist();
        undo.hidden = false;
        document.getElementById("undo").focus();
    });
    document.getElementById("undo").addEventListener("click", () => {
        checked = previousChecks;
        undo.hidden = true;
        persist();
        document.getElementById("clear").focus();
    });
    search.addEventListener("input", update);
    document.querySelectorAll(".tag-pill").forEach(button => {
        const { tag } = button.dataset;
        button.addEventListener("click", () => {
            if (!activeTags.delete(tag)) activeTags.add(tag);
            button.setAttribute("aria-pressed", String(activeTags.has(tag)));
            update();
        });
    });
    filters.querySelector("button").addEventListener("click", () => {
        activeTags.clear();
        search.value = "";
        document.querySelectorAll(".tag-pill").forEach(button => button.setAttribute("aria-pressed", "false"));
        search.focus();
        update();
    });
    hidePacked.addEventListener("click", () => {
        hide = !hide;
        hidePacked.setAttribute("aria-pressed", String(hide));
        update();
    });

    const copy = document.getElementById("copy");
    const copyLabel = copy.querySelector("span");
    let reset;
    copy.addEventListener("click", async () => {
        clearTimeout(reset);
        try {
            await navigator.clipboard.writeText(checklistText(items, checked));
            copyLabel.textContent = "Copied!";
        } catch {
            copyLabel.textContent = "Copy failed";
        }
        reset = setTimeout(() => { copyLabel.textContent = "Copy list"; }, 1600);
    });

    document.querySelectorAll(".tool-actions, .packing-controls, .list-tools")
        .forEach(element => { element.hidden = false; });
    update();
}

async function init() {
    message.textContent = "Loading checklist…";
    try {
        const response = await fetch(DATASET_URL);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        start(parseItems(await response.json()));
    } catch (error) {
        console.error(error);
        const retry = document.createElement("button");
        retry.className = "btn";
        retry.textContent = "Try again";
        retry.addEventListener("click", () => location.reload());
        message.replaceChildren("Checklist data could not be loaded. ", retry);
    }
}

init();
