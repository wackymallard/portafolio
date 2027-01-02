#!/usr/bin/env python3
"""Joins this program's input and output to a socket: how the bridge, which has
no special rights, runs the one helper that needs them (phone-key.py)."""
import os
import socket
import sys
import threading

link = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
link.connect(sys.argv[1])


def pass_on():
    while data := os.read(0, 4096):
        link.sendall(data)
    # The helper stops when its input closes.
    link.shutdown(socket.SHUT_WR)


threading.Thread(target=pass_on, daemon=True).start()
while data := link.recv(4096):
    os.write(1, data)
