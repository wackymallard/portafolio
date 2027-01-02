# HomeRadar privacy policy

_Last updated: December 2026_

HomeRadar shows a live floor plan of your house and which room each person
in your household is in. It works with your own Home Assistant through the
HomeRadar Bridge, a small program you run at home. This page explains what
happens to your information.

## The short version

- **We don't collect your home's data.** The HomeRadar app has no accounts,
  no analytics, no advertising, no tracking and no crash reporting.
- Your floor plans, the people in your household, where they are and the
  history of the rooms they were in stay on your devices: your phone, your
  bridge and your Home Assistant. Away from home, they pass through our relay
  encrypted so that we can't read them.
- **The one exception is plans (Plus and Pro).** If you buy one, the purchase
  history is kept by Apple or Google and by RevenueCat, the service we use to
  manage subscriptions, under a random ID for your bridge. No name, no email.
- Nothing is sold, and nothing is used for advertising or tracking.

## What the app handles, and where it goes

| Information | Where it is kept | Who can see it |
| --- | --- | --- |
| Floor plans, room names and pictures you add | On your phone and on your bridge | Your household's paired phones and screens |
| People in your household (name, colour, which phone sensor is theirs) | On your bridge, set up on its setup page | Your paired phones and screens |
| Where people are right now | Worked out by your bridge from your Home Assistant sensors; kept in memory only | Your paired phones and screens |
| Which rooms people were in (activity history) | On your bridge, for the last 24 hours on Free, 30 days on Plus or 90 days on Pro (you can set a shorter limit on the bridge), or until you delete it. When a plan ends, older history is kept 7 more days, then deleted. | Your paired phones and screens, when you open the Activity tab |
| The pairing between your phone and your bridge (a random key made for that phone) | In your phone's secure storage (Keychain on iPhone and iPad, Keystore on Android) and on your bridge | Only that phone and your bridge |

Your phone talks to your bridge over your home Wi-Fi, and every message is
encrypted with the key made for that phone. Your Home Assistant access token
stays on the bridge and is never sent to the app.

## Away from home (optional)

Remote access comes with Plus and Pro, and is off unless you turn it on on
your bridge's setup page. When it's on, your bridge and your phone exchange
the same encrypted messages through the HomeRadar relay, which we run on
Cloudflare (or through a relay you set up on your own Cloudflare account, if
you prefer). The relay passes along messages it can't read: the keys exist
only on your phone and your bridge. Like any internet service, it handles the
IP addresses of your bridge and phone, when they connect and how much data
passes; it doesn't store them. It does keep your bridge's random ID and what
RevenueCat says about its plan (which plan, until when), to know whether to
let it connect. Cloudflare's handling of requests is covered by Cloudflare's
own privacy policy.

## Plans (Plus and Pro)

Plus and Pro are subscriptions sold through the App Store or Google Play.
Whoever buys one, everyone paired with the same bridge gets it.

- **What we keep:** the purchase history for your bridge's plan (which plan,
  price and currency, store country, purchase, renewal, cancellation and
  refund dates, and the store's transaction numbers), filed under a random ID
  your bridge makes for itself (shown on its setup page under Plan). There's
  no account to sign up for, and we don't get your name, email or payment
  details: Apple or Google handle the payment.
- **Who keeps it:** Apple or Google, and RevenueCat, which manages
  subscriptions for us. RevenueCat's handling is covered by its own privacy
  policy. The app tells RevenueCat no device identifiers, no advertising ID
  and no diagnostics.
- **When it's used:** only when you open Plans, when your bridge has (or had)
  a plan and the app keeps it up to date, and when your bridge connects to the
  HomeRadar relay. If you never open Plans and don't use remote access, the
  app never contacts RevenueCat.
- **What for:** only to give your household the plan you paid for. Never for
  advertising or tracking, and never sold.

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
- **Plans:** to have your purchase history deleted from RevenueCat, contact us
  (below) with the ID from your bridge's setup page (Plan). Cancel the
  subscription first in your App Store or Google Play settings. Apple and
  Google keep their own records of purchases under their own policies.

## Children

HomeRadar isn't directed at children and doesn't knowingly collect
information from children. Plans are bought through Apple's or Google's
own purchase screens, which apply their parental controls (such as Ask to
Buy).

## Changes

If HomeRadar starts collecting anything else, this page and the app's privacy
details in the App Store and Google Play will say so before that version is
released. The date at the top shows when it last changed (the plans section
was added in December 2026).

## Contact

Questions about privacy: use the contact details on HomeRadar's App Store or
Google Play page, or open an issue at
<https://github.com/wackymallard/portafolio/issues>.
