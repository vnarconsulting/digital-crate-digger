# Setup

About 10 minutes, once, on your laptop. Use the Google account that owns the Music sheet.

## 1. Turn on the web page

1. In this repo on GitHub, open **Settings**, then **Pages**.
2. Under **Branch**, choose `main` and `/ (root)`, then **Save**.
3. After a minute or two the app is at `https://vnarconsulting.github.io/digital-crate-digger/`.

## 2. Add the script to your sheet

1. Open the Music sheet and choose **Extensions > Apps Script**.
2. Delete what is in the editor. Paste in everything from
   [`apps-script/Code.gs`](../apps-script/Code.gs) (the copy button is at the top right of that page) and save.
3. Go back to the sheet and reload it. A **Crate Digger** menu appears next to Help.
4. Choose **Crate Digger > Set up and show my key**. Google asks for permission the first time:
   - It says the app is not verified, because it is your own script. Choose **Advanced**, then **Go to (project name)**.
   - It asks to see and edit your spreadsheets and to connect to other sites. The script opens only this sheet and looks up
     titles from your links, but Google has no narrower choice for a script used this way.
5. Choose the menu item again if the key did not show. Copy the key.

This adds one tab, **App data**. Your three original tabs are not touched.

## 3. Get the web app link

1. In Apps Script, choose **Deploy > New deployment**.
2. Click the gear and choose **Web app**. Set **Execute as** to **Me** and **Who has access** to **Anyone**.
   "Anyone" lets the app reach the script. Without your key the script answers with an error and nothing else.
3. Choose **Deploy** and copy the **Web app URL**. It ends in `/exec`.

## 4. Connect

1. Open the app on your laptop. Paste the link and the key, then **Connect**.
2. Choose your `starting-list.json` file. Titles and covers fill in over the next several minutes; you can use the app meanwhile.
3. Open **Settings** (top right), choose **Show the code**, and scan it with your phone's camera.
4. On the phone, open Chrome's menu and choose **Add to Home screen**, then **Install**.

After it is installed, **Crate Digger** shows up when you tap **Share** in YouTube, Spotify, SoundCloud or Instagram.

## If something goes wrong

| What you see | What to do |
|---|---|
| "That key does not match" | Copy the key again from the **Crate Digger** menu in the sheet. |
| "Could not reach that link" | Check that **Who has access** is **Anyone** and that the link ends in `/exec`. |
| Crate Digger is not in the phone's share menu | It has to be installed from Chrome (step 4), not saved as a bookmark. |
| You lost the phone, or shared the key by mistake | In Apps Script, open **Project settings**, delete `KEY` under **Script properties**, then run the menu item again for a new key. |
