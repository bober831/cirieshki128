Echo Chat community feature update

Files to replace/add:
- Replace src/server.js
- Add src/community.js
- Add public/community.js
- Add public/community.css
- Replace public/index.html
- Replace public/admin.html

Important: src/community.js stores shared tasks and chat messages in DATA_DIR/community.json (or ./data/community.json if DATA_DIR is not set). It does not modify the existing store.json.

The short invite key is 8 characters. The participant display name is copied from the invite key label in the admin panel.
