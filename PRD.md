# InstaHost product requirements

## Goal

Give people control over how they browse Instagram Web in their existing signed in session
Frequent actions belong beside the content they affect
Power users can manage advanced settings without adding clutter for everyone else
The extension is open source and requires no backend or subscription or separate credentials

## Supported browsers

Desktop Firefox and Chrome are equally required release targets
Each release must provide an installable build for each browser with its own installation instructions
A successful Chromium test cannot establish Firefox support
Record the exact stable browser versions tested for each release
Use a browser specific implementation when necessary to deliver the same user outcome
When an optional feature has no viable equivalent document the limitation and explain it in the interface
Failure of any core acceptance check in either browser blocks release

## Product scope

Use the RyukGram feature audit through v1.6.0 as the detailed inventory
Track every audited behavior and its support status in each browser in FEATURES.md
The following groups define the intended user experience

### Privacy

- Configurable read receipt controls where supported
- Typing and activity visibility controls
- Story visibility preferences
- Per-account and per-chat privacy settings
- Local privacy profiles
- Hidden chat interface
- App locking
- Encrypted local storage
- Password-protected backups
- Tracking parameter removal
- External link handling

### Media and downloads

- Download accessible and permitted posts, reels, stories, highlights and profile media
- Carousel support
- Quality selection
- Audio extraction for permitted media
- Parallel download manager
- Progress indicators
- Automatic retries
- Duplicate detection
- Download history
- Custom filenames
- Local media gallery
- Searchable media collections
- Protected folders
- Media import and export
- Image and video viewer
- Zoom, cropping and playback controls
- Picture-in-picture
- Local media organization

### Reels

- Persistent playback controls
- Playback speed
- Seek and scrubber
- Custom interaction controls
- Automatic scrolling
- Sponsored content filtering
- Engagement filters
- Reel consumption limits
- Daily and weekday schedules
- Strict focus mode
- Usage dashboard
- Content exemptions
- Remembered playback preferences

### Stories

- Playback speed and seeking
- Pause and resume controls
- Disable automatic advancement
- Story navigation improvements
- Custom action buttons
- Story comment visibility controls
- Copy story links
- Personal story archive
- Story viewer search and filtering
- Available story statistics
- Custom story appearance

### Messages

- Messages-only mode
- Scheduled focus profiles
- Custom chat backgrounds
- GIF and video backgrounds
- Pinned conversations and recipients
- Custom notification preferences
- Voice note downloads where permitted
- Audio playback improvements
- Favorite GIFs
- Conversation search improvements
- Local conversation organization
- Hide call buttons and distracting interface components

### Profiles and analytics

- Profile information copying
- Full numerical statistics where available
- Profile grid statistics overlays
- Follower and following analysis using authorized data
- Follower snapshots
- Growth visualization
- Non-follower identification
- Sorting and filtering
- Follow request management
- Profile notes
- Local profile visit history
- User-controlled watchlists with conservative request pacing
- Local profile appearance previews

### Content filtering

- Sponsored content removal
- Suggested post removal
- Suggested account removal
- Meta AI interface removal
- Threads promotion removal
- Survey filtering
- Hidden keywords
- Hidden accounts
- Engagement thresholds
- Reels filtering
- Story filtering
- Feed filtering
- Explore customization
- Search suggestion removal
- Music and trending card filtering
- Granular controls for every Instagram surface

### Appearance

- Light, dark and AMOLED themes
- Custom accent colors
- Custom typography
- Custom icons
- Navigation customization
- Reorderable tabs
- Hideable tabs
- Custom interface density
- Grid feed layouts
- Custom profile themes
- Custom chat themes
- Configurable overlays
- Button placement customization
- Live theme previews
- Local-only appearance overrides
- Importable and exportable themes

### Interaction safeguards

Configurable confirmation dialogs for accidental likes, follows, unfollows, comments, reactions, reposts, calls, voice messages, and other consequential interactions.

### Advanced functionality

- Multiple settings profiles
- Per-account configuration
- Feature dependency management
- Individual feature kill switches
- Global extension kill switch
- Configuration backup and restore
- Configuration merging
- Notification history
- Storage management
- Cache management for extension-owned data
- Diagnostic logs
- Compatibility reporting
- Request pacing and rate-limit backoff
- Keyboard shortcuts
- Localization
- Update information
- Experimental feature management

## Controls and privacy

The popup provides quick actions and feature search and profile selection and a global kill switch
The settings dashboard provides keyboard navigation and typo tolerant search and favorites and presets and live previews and compatibility explanations
Contextual actions appear beside relevant content and can be disabled individually
Use minimal permissions and separate local data by Instagram account
Keep credentials and session cookies out of extension storage and logs
Exclude telemetry and remote executable code
Respect content access restrictions and disappearing media expectations
Describe the actual effect of privacy controls and verify any claimed effect on what another account can see

## Core release acceptance checks

Run each check against the packaged extension in both Firefox and Chrome

1. Install in a clean browser profile and open the popup and dashboard without errors
2. Change a setting with the keyboard and confirm the effect on Instagram and its persistence after a browser restart
3. Navigate between feed and reels and messages without duplicate controls or stale actions
4. Switch accounts and verify that settings and history from the first account remain isolated
5. Download permitted test media and verify the file and completion status then exercise cancellation or failure recovery
6. Enable and disable a feed filter and verify that the affected content returns when disabled
7. Use the global kill switch and verify that injected controls disappear and native Instagram interactions still work
8. Compare extended browsing with and without the extension and investigate scrolling regressions or growing observer counts

Record the artifact and browser version and pass or fail result for each check in TESTING.md
Track fixture coverage separately from live Instagram verification
A missing authenticated test environment leaves the live check pending
