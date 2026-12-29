// SPDX-License-Identifier: MPL-2.0
// Resolve siblings independently of the caller's working directory so that
// user-supplied media paths remain relative to the launching shell.
package main

import (
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
)

func main() {
	exe, err := os.Executable()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	dir := filepath.Dir(exe)
	node := "node"
	if runtime.GOOS == "windows" {
		node = "node.exe"
	}
	args := append([]string{filepath.Join(dir, "app", "crispemu.js")}, os.Args[1:]...)
	child := exec.Command(filepath.Join(dir, "runtime", node), args...)
	child.Stdin, child.Stdout, child.Stderr = os.Stdin, os.Stdout, os.Stderr
	if err = child.Start(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	// A console interrupt reaches both processes. Stay around to reap Node.
	interrupts := make(chan os.Signal, 1)
	signal.Notify(interrupts, os.Interrupt)
	if err = child.Wait(); err != nil {
		if exit, ok := err.(*exec.ExitError); ok {
			os.Exit(exit.ExitCode())
		}
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
