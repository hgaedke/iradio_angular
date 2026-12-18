This project contains:
- src/: An angular based frontend implementing an internet radio.
- servers/media_server/: A media server which provides music and video files to be played back inside the internet radio.
- servers/command_server/: A command server which serves two websockets: one to the internet radio and one to a mobile device. With this, the mobile device can control the internet radio via the command server.