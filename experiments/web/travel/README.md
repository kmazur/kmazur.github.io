# Travel Checklist

[Serve the repository over HTTP](../../../README.md#run-locally) and open [the checklist](http://127.0.0.1:8000/experiments/web/travel/).

- Search matches an item's name, note or tags. Selecting several tags shows items with any selected tag. Search and tag filters work together.
- Open **Filters** on a phone to choose tags. Category buttons hide or show their contents. The overall progress count always covers the full list.
- **Copy list** copies both packed and remaining items with quantities, including filtered items. Browser clipboard permission may be required.
- **Clear** in the header clears all checks. Use **Undo** to restore them before you check another item or reload. **Clear filters** resets only search and tags.

Edit [data.json](data.json) to change the packing list. Each item needs a unique string `id` and a `name`. Keep IDs stable when renaming items. The optional fields are `category`, `qty`, `note` and `tags`.

[checklist.js](checklist.js) handles data validation, clipboard text and storage. [app.js](app.js) renders the page, defines the selectable tag groups and binds controls. Progress uses `travel-packing-checklist-v2` in local storage and can read v1 records. If storage is blocked, the page still works and reports that changes last only until reload.
