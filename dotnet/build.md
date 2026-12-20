---
package: build
artifact: Directory.Build.targets
used-by: Rethunk-Tech/mortar-bepinex-bridge
---

# .NET build

A project declares itself .NET by holding a `.csproj` or `Directory.Build.targets`, so
these entries bind every directory that has one.

### canon dotnet-build-00001

**Rule.** Restore is locked: `RestorePackagesWithLockFile` is true and CI restores with
`--locked-mode`. Game and SDK references are not absolute `HintPath`s into
`C:\Program Files (x86)\...`.
**Why.** A floating restore lets a new upstream release change a build without a lockfile
commit. An absolute HintPath works on one developer's machine and fails everywhere else.
**Instead of.** Restoring unlocked, or pointing `<HintPath>` at a local Steam or Program
Files install.
key: Directory.Build.targets#Project.PropertyGroup.RestorePackagesWithLockFile
severity: recommended
