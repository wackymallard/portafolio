# HomeRadar privacy policy

_Last updated: December 2026_

HomeRadar shows a live floor plan of your house and which room each person
in your household is in. It works with your own Home Assistant through the
HomeRadar Bridge, a small program you run at home. This page explains what
happens to your information.

## The short version

- **We don't collect your data.** The HomeRadar app has no accounts, no
  analytics, no advertising, no tracking and no crash reporting.
- Your floor plans, the people in your household, where they are and the
  history of the rooms they were in stay on your devices: your phone, your
  bridge and your Home Assistant.
- Nothing is sold or shared, because we don't have it.

## What the app handles, and where it goes

| Information | Where it is kept | Who can see it |
| --- | --- | --- |
| Floor plans, room names and pictures you add | On your phone and on your bridge | Your household's paired phones and screens |
| People in your household (name, colour, which phone sensor is theirs) | On your bridge, set up on its setup page | Your paired phones and screens |
| Where people are right now | Worked out by your bridge from your Home Assistant sensors; kept in memory only | Your paired phones and screens |
| Which rooms people were in (activity history) | On your bridge, deleted after 30 days by default (you choose 1 to 365) or whenever you delete it | Your paired phones and screens, when you open the Activity tab |
| The pairing between your phone and your bridge (a random key made for that phone) | In your phone's secure storage (Keychain on iPhone and iPad, Keystore on Android) and on your bridge | Only that phone and your bridge |

Your phone talks to your bridge over your home Wi-Fi, and every message is
encrypted with the key made for that phone. Your Home Assistant access token
stays on the bridge and is never sent to the app.

## Away from home (optional)

Remote access is off unless you turn it on on your bridge's setup page. When
it's on, your bridge and your phone exchange the same encrypted messages
through a relay that you set up on your own Cloudflare account. The relay
passes along messages it can't read: the keys exist only on your phone and
your bridge. Like any internet service, it handles the IP addresses of your
bridge and phone, when they connect and how much data passes; HomeRadar's
relay doesn't store them. Cloudflare's handling of your account is covered by
Cloudflare's own privacy policy.

## Permissions

- **Local network**: to find your bridge on your Wi-Fi and talk to it.
- **Camera** (only if you choose to pair with a QR code): to read the code on
  the bridge's setup page. The picture is read on the phone and never saved or
  sent.
- **Photos** (only if you add a picture of your floor plan): the system
  picker gives the app only the picture you choose. Location and other
  details in the photo are removed when it's imported.

The app doesn't use your location, microphone, contacts or advertising
identifier.

## Deleting your information

Everything is on your own devices, so you control it:

- Delete the activity history from the app's Activity tab or the bridge's
  setup page.
- **Forget bridge** in the app removes the pairing from your phone; remove
  the phone on the bridge's setup page too.
- Deleting the app removes everything it kept on your phone.
- Deleting the bridge's data folder removes everything it kept.

## Children

HomeRadar isn't directed at children and doesn't knowingly collect
information from anyone, including children.

## Changes

If HomeRadar ever starts collecting information (for example to manage
subscriptions), this page and the app's privacy details in the App Store
and Google Play will say so before that version is released. The date at the
top shows when it last changed.

## Contact

Questions about privacy: use the contact details on HomeRadar's App Store or
Google Play page, or open an issue at
<https://github.com/wackymallard/portafolio/issues>.
