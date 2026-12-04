# Luna

A photography portfolio (landscape and street) with its own admin. This glossary fixes the words used for its content, in code, docs and conversation.

## Language

**Series**:
An ordered set of photos shown together under one title, in one layout. The primary unit of the portfolio.
_Avoid_: Album, gallery, collection

**Slug**:
The readable, URL-safe name of a series in its public address (`/series/<slug>`), unique within a site. Derived from the title once, when the series is created, and never changed afterwards, by hand or by a later title change.
_Avoid_: Handle, permalink, URL name
