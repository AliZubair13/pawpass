# End-to-end: the Max flow on the live sites

`max_flow.e2e.mjs` runs the whole Max flow against the live sites with a real model, from this machine. This folder is not part of any site and is never deployed.

It opens https://pawpass-lodge-clns.pages.dev, puts your key and model in the AI settings, and sends these messages:

| Step | Message | Checks |
| --- | --- | --- |
| 1 | Board my 72 lb golden Max, Feb 12 to 16, with a bath before pickup | Refused, naming Feb 13 |
| 2 | Sorry, he's 58 lb. | Takes the stay |
| 3 | Double coat. Yes, check with the clinic. | Bordetella expired (notes any RAC-CHK- reference) |
| 4 | Yes, please find booster times. | 1 to 6 times as choices |
| 5 | (picks the first time) | A RAC- reference |
| 6 | Hold the stay under Zubair. | An HPL- reference, held pending the booster, after the hold dialog |
| 7a | Please book his bath. | 1 to 6 bath times as choices |
| 7b | (picks the first time) | An SNS- reference |

While each step runs, the script:
- clicks Allow on each consent card;
- fills the clinic's window (pet ID MAX-4821, last name Rivera) and the groomer's (dog's name Max);
- confirms the lodge's hold dialog.

Every step also fails on the runtime's 90-second timeout. A consent card also fails its step if its request holds a name, pet ID or reference, or has no 2027.

At the end it prints a table of step, PASS or FAIL, seconds and notes. It exits with 1 if any step failed.

## The key

The script reads the key only from `E2E_API_KEY`. It types the key into the page's password field, and nowhere else.

The script never writes the key to a file and never prints it: every line it prints has the key taken out first. The browser profile is a fresh temporary one, deleted when the run ends. No trace, video or screenshot is recorded.

Each run uses your key for real model calls, about 25 to 40 of them. Each run also makes real simulated bookings on the demo sites: a clinic booster and a groom.

## Run it (PowerShell)

```powershell
cd C:\Users\ZUBAIR\pawpass\tests-e2e
npm install
$env:E2E_API_KEY = Read-Host "API key" -MaskInput
$env:E2E_MODEL = "<the model you pick in the AI settings>"
node max_flow.e2e.mjs
Remove-Item Env:E2E_API_KEY, Env:E2E_MODEL
```

`Read-Host -MaskInput` needs PowerShell 7. In Windows PowerShell 5.1, use this instead:

```powershell
$env:E2E_API_KEY = [System.Net.NetworkCredential]::new("", (Read-Host "API key" -AsSecureString)).Password
```

Either way the key is never typed on the command line, so it stays out of the PowerShell history.

## Options

| Variable | Meaning |
| --- | --- |
| `E2E_MODEL` | Required. The model, exactly as the settings' Model field takes it for your provider. |
| `E2E_ROUTER` | The Provider URL, for a key whose provider the page does not detect. |
| `E2E_BROWSER` | `chrome` (default) uses the installed Google Chrome. `chromium` uses Playwright's own, after `npx playwright install chromium`. |
| `E2E_HEADED` | `1` shows the browser while it runs. |
| `E2E_DRY_RUN` | `1` only loads the page and checks the chat and settings are there. It needs no key. |
| `E2E_LODGE_URL` | Another lodge URL, such as a preview deployment. |
