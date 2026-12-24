# Whipper

The hooks that show your Claude Code sessions in [Claude Whipper](https://github.com/nguyenbinhanltv/whipcode), an
unofficial pixel-art overlay: a dev with a whip, and a desk for every session.

The plugin needs the app, either on this computer or at the other end of an SSH connection. Without it, nothing
happens. Each hook passes its event on to `127.0.0.1`, port 4789 or `CLAUDE_WHIPPER_PORT`, and nowhere else. The app
reads ids, the working folder, the names of tools and the like, and drops the rest, such as prompts and commands.

```
/plugin install whipper --marketplace nguyenbinhanltv/whipcode
```

The hooks need `sh` and `curl`. On Windows, use **Connect Agents** in the menu of the app instead.
