# Working on the repository

These instructions apply to all contributors and agent runtimes.

1. Identify the user-visible outcome and read its module page. Check the referenced functions and tests in this checkout.
2. For shared state, write down the actor, expected revision, failures, atomic boundary and external effects. Record a design decision when a trade-off changes the trust boundary or persistence model.
3. Implement one testable behavior. Validate on an empty installation, on an existing workspace and with a conflicting edit when relevant.
4. Update the owning wiki page. Mark proposed work in the roadmap. Keep credentials, transcripts, machine paths and transient status out of documentation.
5. Verify links, compilation, tests and the production bundle. For each unresolved limitation describe who it affects and how to reproduce it safely.
