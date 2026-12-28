# Carried along as it is

`robotjs-win32-x64.node` is the Windows build of [@hurdlegroup/robotjs](https://github.com/hurdlegroup/robotjs) 0.12.3, taken unchanged from that package (`prebuilds/win32-x64/@hurdlegroup+robotjs.node`). Its license is in `robotjs-LICENSE.md`.

The helper uses it for one thing: typing any character on Windows, where the library that moves the mouse only types plain English letters.

It's kept here as a file because the package builds itself from source when it is installed on a system it has no ready build for, such as Linux or Windows on an ARM chip. Where that fails the package isn't there at all, and the server built on that machine would come out without the Windows part. As a file, every machine builds the same server.

To take a newer one: copy the same file from the newer package, and say which version here.
