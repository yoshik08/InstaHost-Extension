InstaHost
InstaHost is an open source browser extension for customizing Instagram Web within the active browser session
Desktop Firefox and Chrome are equally required release targets
Use PRD.md for product scope and release acceptance checks
Keep all features usable without a separate login or backend or subscription
Working in this repository
Start with the current request and inspect the relevant code and working tree
Read PROGRESS.md for the last verified state and FEATURES.md for the affected feature entries when those files exist
For open ended implementation work choose the next unblocked feature and carry it through integration and testing
For a scoped fix or review stay within that scope
Derive build and test commands from the repository scripts and lockfile and record working commands in TESTING.md
Preserve unrelated changes and make routine reversible engineering decisions independently
Product specification
The RyukGram feature audit covering SCInsta through v1.6.0 is the primary inventory
Use https://github.com/faroukbmiled/RyukGram and its release history to resolve behavior and identify omissions
Implement browser behavior independently
Record the actual audit path and upstream release references in FEATURES.md so future sessions can find the evidence
If the audit is missing record that gap and continue with verified items
Never claim exhaustive coverage from the category summary alone

Give every distinct behavior a stable entry in FEATURES.md
Merge equivalent entries while retaining source names and independently configurable options
Track feasibility separately from implementation and verification
Use the feasibility classes direct support or browser equivalent or partial support or unavailable on Instagram Web or incompatible with security and privacy
For an equivalent describe what the user can actually accomplish
For partial or unavailable behavior document the exact limitation in COMPATIBILITY.md and continue with other features
User interface
Keep profile switching and frequent actions and feature search and the global kill switch within reach in the popup
Use the dashboard for searchable settings with plain language explanations and keyboard navigation and progressively disclosed advanced controls
Include typo tolerant search and favorites and recently changed settings and presets and live previews and dependency and compatibility indicators
Put contextual controls beside the relevant media or conversation or story and let users disable each control separately
Use consistent typography and spacing and icons and restrained motion across all three surfaces
Provide accessible names and visible focus and keyboard operation
Explain unavailable controls and avoid presenting a local visibility change as an account privacy guarantee
Implementation
Prefer TypeScript and Manifest V3
Choose WXT or React or IndexedDB only where justified by existing code and requirements
Give each feature explicit configuration and dependencies and capability detection and initialization and cleanup
Centralize selectors and navigation and shared media discovery so an Instagram layout change can be fixed in one place
Handle client side navigation and lazy rendering and recycled DOM nodes and account changes
A missing control or a failed module must leave Instagram and unrelated modules usable
Turning a feature off must remove its controls and release its observers and listeners and pending work
Apply the same cleanup when changing accounts or using the global kill switch

Initialize features on demand and use targeted observation and event delegation and bounded caches
Avoid continuous polling and repeated page scans and duplicate requests
Compare scrolling and responsiveness and memory with the extension enabled and disabled across repeated navigation and extended reel playback and parallel downloads
Record the workload and observed results before claiming a performance improvement
Data and permissions
Use the minimum permissions needed for each feature
Keep configuration and history and protected content local and isolated by Instagram account
Never request Instagram credentials or export tokens or session cookies
Exclude telemetry and third party analytics and ads and remote executable code
Respect account authorization and content access restrictions and disappearing media expectations
Limit archives and downloads to accessible content the user is permitted to retain
Use appropriate encryption and key management for protected data and backups
Document what locking protects and keep secrets and message content out of diagnostic logs
Keep network requests transparent and bounded and back off when rate limited
Verification and handoff
Test the user visible result of a change and its disabled state and failure behavior
Cover feature isolation and settings persistence and account separation and navigation and downloads and recovery with automated tests
Use synthetic fixtures when authenticated access is unavailable
Record fixture results separately from live browser verification and name the precise manual check that remains
Never mark a feature working on the strength of a rendered toggle or an empty handler
For a release run the production build and type checks and relevant tests and verify installation from the actual browser ready output
Report failures and unverified browsers explicitly

Keep these files current when their contents change
- FEATURES.md records source coverage and feasibility and implementation and verification for each feature
- ARCHITECTURE.md records major engineering decisions and their rationale
- PROGRESS.md records completed work and blockers and the next actionable task
- COMPATIBILITY.md records browser and Instagram limitations and supported alternatives
- TESTING.md records reproducible commands and coverage and known issues and outstanding live checks
- README.md explains installation from the build output and how to use the extension
Produce separate Firefox and Chrome packages and test each in its target browser
Release readiness requires passing the core checks in PRD.md in both browsers and documenting verification for every feature claimed as supported