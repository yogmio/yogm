# Required Libraries

Download the following libraries and place them in this `/libs/` folder.

## 1. ethers.js (v6.x UMD)

Download from:
https://cdn.ethers.io/lib/ethers-6.9.0.umd.min.js

Rename to: `ethers.umd.min.js`

Alternative sources:
- https://unpkg.com/ethers@6.9.0/dist/ethers.umd.min.js
- https://cdnjs.cloudflare.com/ajax/libs/ethers/6.9.0/ethers.umd.min.js

## 2. Fabric.js (v5.x)

Download from:
https://cdnjs.cloudflare.com/ajax/libs/fabric.js/5.3.1/fabric.min.js

Rename to: `fabric.min.js`

Alternative sources:
- https://unpkg.com/fabric@5.3.1/dist/fabric.min.js
- http://fabricjs.com/build/ (custom build)

## Quick Download Script (Unix/Mac)

```bash
cd libs

# ethers.js
curl -o ethers.umd.min.js "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.9.0/ethers.umd.min.js"

# Fabric.js
curl -o fabric.min.js "https://cdnjs.cloudflare.com/ajax/libs/fabric.js/5.3.1/fabric.min.js"
```

## Quick Download Script (Windows PowerShell)

```powershell
cd libs

# ethers.js
Invoke-WebRequest -Uri "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.9.0/ethers.umd.min.js" -OutFile "ethers.umd.min.js"

# Fabric.js
Invoke-WebRequest -Uri "https://cdnjs.cloudflare.com/ajax/libs/fabric.js/5.3.1/fabric.min.js" -OutFile "fabric.min.js"
```

## Verification

After downloading, your `/libs/` folder should contain:

```
libs/
├── ethers.umd.min.js    (~800KB)
├── fabric.min.js        (~300KB)
└── DOWNLOAD_LIBRARIES.md
```

## Notes

- These libraries are loaded synchronously in index.html
- No ES modules or npm required
- All scripts use the global namespace (window.ethers, window.fabric)
- For production, consider using a CDN with proper cache headers if preferred
