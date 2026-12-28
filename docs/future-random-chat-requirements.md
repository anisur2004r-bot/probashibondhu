# ProbashiBondhu — Mandatory Requirements for Future Random Chat Phase

Status: **Recorded / Not Yet Implemented (Do NOT implement during Phase 2)**

All requirements below are preserved from the approved product specification for the future Random Chat phase.

## 1. Login & Eligibility
- Random Chat requires registration and login.
- Only email-verified and active members (`accountStatus === 'active'` and `emailVerified === true`) can enter Random Chat.
- Logged-out visitors must be redirected to `/login`.
- Unverified or suspended accounts must be blocked from Random Chat.

## 2. Automatic Online & Availability
- There must be **NO** manual "Available", "Go Online", or similar toggle button on the Random Chat page.
- Entering the Random Chat page automatically sets presence to Online, makes the member available for matching, and starts matchmaking.
- Leaving the Random Chat page, navigating away, logging out, or disconnecting updates availability and presence immediately.
- Handle unexpected disconnects reliably on the server / RTDB `onDisconnect()` to prevent stale Online status.
- Prevent duplicate matchmaking requests and multiple simultaneous active chat sessions.
- Never match a member who is already in an active chat.
- Respect account status and privacy settings.

## 3. Anonymous Chat Identity
- Display the other member's profile picture (compressed thumbnail from `avatars/{uid}`, or initials monogram fallback).
- Display **"Anonymous Member"** instead of their real name.
- Never expose Full Name, Email, Country, City, Home District, or other identifying profile data in the UI, room IDs, metadata, API responses, or notifications.
- Keep chats anonymous for both participants.

## 4. Block External Contact Sharing
Detect and block attempts to share:
- Email addresses, phone numbers, WhatsApp numbers.
- Facebook, Instagram, TikTok, and other social media links or usernames.
- External website links.
- Requests to contact each other outside ProbashiBondhu or exchange personal contact info.
- Common spelling variations, inserted spaces, symbols, obfuscated links, and alternative formats.

## 5. Inappropriate Message Restrictions
Detect and restrict:
- Abusive and insulting language.
- Hate speech and discriminatory language.
- Sexual harassment and explicit content.
- Threats and targeted harassment.
- Spam and suspicious repeated messages.

## 6. Message Warning System
- Violating messages must not be delivered.
- Show an immediate, persistent in-chat warning explaining why the message was blocked.
  - Example: *"Your message was not sent because sharing personal contact information or external social media links is not allowed on ProbashiBondhu."*
- Repeated violations may trigger temporary chat restrictions.

## 7. Report & Block System
- Members can report inappropriate messages or users.
- Members can block another member.
- Prevent re-matching or future communication between blocked members.

## 8. Server-Side Moderation & Security
- All message moderation happens **server-side before message delivery** (Express + Firebase Admin SDK).
- Frontend validation alone is insufficient.
- Prevent bypassing moderation via reformatting.
- Disallow editing previously sent messages.
- Store moderation logs for authorized admin review only.
- Protect reports and moderation records from ordinary members.
- Apply strict rate limits and anti-spam protections.

## 9. Free Moderation Architecture & Documented Limitations
- Practical free stack (no paid moderation APIs): server-side text normalization, regex/pattern matching, configurable word/phrase list, URL/email/phone/social handle detection, repeated-message/spam detection, and admin review for reports.
- **Limitations:** No automated filter can guarantee 100% prevention of obfuscated contact sharing or abusive language; human admin review of reported cases and blocking remain essential safeguards.
