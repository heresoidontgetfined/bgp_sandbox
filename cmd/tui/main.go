package main

import (
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strings"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/lipgloss"
)

type model struct {
	peerCount       int
	enableEBGP      bool
	enableIBGP      bool
	mysterMode      bool
	gracefulRestart bool
	multiPath       bool
	cursor          int
	ready           bool
	showingHelp     bool
	quitting        bool
}

var (
	// Color palette
	purple   = lipgloss.Color("#7D56F4")
	pink     = lipgloss.Color("#FF6AC1")
	cyan     = lipgloss.Color("#00D9FF")
	green    = lipgloss.Color("#48FF48")
	yellow   = lipgloss.Color("#FFD700")
	orange   = lipgloss.Color("#FF8C00")
	red      = lipgloss.Color("#FF4444")
	gray     = lipgloss.Color("#626262")
	darkGray = lipgloss.Color("#3C3C3C")
	white    = lipgloss.Color("#FAFAFA")

	// Border styles
	titleBorder = lipgloss.NewStyle().
		Border(lipgloss.RoundedBorder()).
		BorderForeground(purple).
		Padding(0, 2).
		Bold(true).
		Foreground(cyan).
		Align(lipgloss.Center)

	sectionHeaderStyle = lipgloss.NewStyle().
		Bold(true).
		Foreground(yellow).
		Underline(true).
		MarginTop(1).
		MarginBottom(1)

	selectedStyle = lipgloss.NewStyle().
		Bold(true).
		Foreground(pink).
		Background(darkGray).
		Padding(0, 1)

	normalStyle = lipgloss.NewStyle().
		Foreground(white).
		Padding(0, 1)

	valueStyle = lipgloss.NewStyle().
		Foreground(green).
		Bold(true)

	labelStyle = lipgloss.NewStyle().
		Foreground(cyan)

	helpStyle = lipgloss.NewStyle().
		Foreground(gray).
		MarginTop(1).
		Align(lipgloss.Center)

	buttonStyle = lipgloss.NewStyle().
		Border(lipgloss.RoundedBorder()).
		BorderForeground(purple).
		Padding(0, 3).
		Bold(true).
		Foreground(green)

	buttonSelectedStyle = lipgloss.NewStyle().
		Border(lipgloss.DoubleBorder()).
		BorderForeground(pink).
		Background(darkGray).
		Padding(0, 3).
		Bold(true).
		Foreground(yellow)

	boxStyle = lipgloss.NewStyle().
		Border(lipgloss.RoundedBorder()).
		BorderForeground(purple).
		Padding(1, 2).
		MarginTop(1)

	helpBoxStyle = lipgloss.NewStyle().
		Border(lipgloss.RoundedBorder()).
		BorderForeground(cyan).
		Padding(1, 2).
		MarginTop(1).
		MarginBottom(1)

	bgpAsciiText = lipgloss.NewStyle().
		Foreground(purple).
		Bold(true).
		Render(`
    ██████╗  ██████╗ ██████╗
    ██╔══██╗██╔════╝ ██╔══██╗
    ██████╔╝██║  ███╗██████╔╝
    ██╔══██╗██║   ██║██╔═══╝
    ██████╔╝╚██████╔╝██║
    ╚═════╝  ╚═════╝ ╚═╝
`)

	// BGP Packet ASCII Art (simplified BGP OPEN message header)
	bgpPacketArt = lipgloss.NewStyle().
		Foreground(cyan).
		Bold(true).
		Render(`
    ┌─────────────────────────────────────────────────────────────┐
    │  0                   1                   2                   │
    │  0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 │
    ├───────────────────────────────────────────────────────────────┤
    │                    Marker (all ones)                          │
    │                          ...                                  │
    ├───────────────────────────────────────────────────────────────┤
    │         Length            │      Type (OPEN=1)                │
    ├───────────────────────────────────────────────────────────────┤
    │  Version  │   My AS       │     Hold Time                     │
    ├───────────────────────────────────────────────────────────────┤
    │                    BGP Identifier                             │
    ├───────────────────────────────────────────────────────────────┤
    │ Opt Len   │         Optional Parameters...                    │
    └───────────────────────────────────────────────────────────────┘
`)
/*
	subtitle = lipgloss.NewStyle().
		Foreground(cyan).
		Italic(true).
		Align(lipgloss.Center).
		Render("Educational Border Gateway Protocol Sandbox")
*/
)

func initialModel() model {
	return model{
		peerCount:       4,
		enableEBGP:      true,
		enableIBGP:      false,
		mysterMode:      false,
		gracefulRestart: true,
		multiPath:       false,
		cursor:          0,
	}
}

func (m model) Init() tea.Cmd {
	return nil
}

func (m model) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.KeyMsg:
		// Help modal handling
		if m.showingHelp {
			switch msg.String() {
			case "q", "esc", "enter", " ":
				m.showingHelp = false
			}
			return m, nil
		}

		switch msg.String() {
		case "ctrl+c", "q", "esc":
			m.quitting = true
			return m, tea.Quit

		case "up", "k":
			if m.cursor > 0 {
				m.cursor--
			}

		case "down", "j":
			if m.cursor < 7 {
				m.cursor++
			}

		case "left", "h":
			m.decrementValue()

		case "right", "l":
			m.incrementValue()

		case "enter", " ":
			if m.cursor == 6 {
				// Launch button
				m.ready = true
				return m, m.launchBrowser
			} else if m.cursor == 7 {
				// Help button
				m.showingHelp = true
			} else {
				m.toggleBooleans()
			}

		case "?":
			m.showingHelp = true
		}
	}

	return m, nil
}

func (m *model) incrementValue() {
	switch m.cursor {
	case 0: // Peer count
		if m.peerCount < 10 {
			m.peerCount++
		}
	case 1: // eBGP toggle
		m.enableEBGP = !m.enableEBGP
	case 2: // iBGP toggle
		m.enableIBGP = !m.enableIBGP
	case 3: // Mystery mode
		m.mysterMode = !m.mysterMode
	case 4: // Graceful restart
		m.gracefulRestart = !m.gracefulRestart
	case 5: // MultiPath
		m.multiPath = !m.multiPath
	}
}

func (m *model) decrementValue() {
	switch m.cursor {
	case 0: // Peer count
		if m.peerCount > 2 {
			m.peerCount--
		}
	case 1: // eBGP toggle
		m.enableEBGP = !m.enableEBGP
	case 2: // iBGP toggle
		m.enableIBGP = !m.enableIBGP
	case 3: // Mystery mode
		m.mysterMode = !m.mysterMode
	case 4: // Graceful restart
		m.gracefulRestart = !m.gracefulRestart
	case 5: // MultiPath
		m.multiPath = !m.multiPath
	}
}

func (m *model) toggleBooleans() {
	switch m.cursor {
	case 1:
		m.enableEBGP = !m.enableEBGP
	case 2:
		m.enableIBGP = !m.enableIBGP
	case 3:
		m.mysterMode = !m.mysterMode
	case 4:
		m.gracefulRestart = !m.gracefulRestart
	case 5:
		m.multiPath = !m.multiPath
	}
}

func (m model) View() string {
	if m.quitting {
		goodbye := lipgloss.NewStyle().
			Foreground(pink).
			Bold(true).
			Align(lipgloss.Center).
			Render("\n\n👋  Goodbye! Thanks for using BGP Sandbox!\n\n")
		return goodbye
	}

	if m.ready {
		launching := lipgloss.NewStyle().
			Foreground(green).
			Bold(true).
			Align(lipgloss.Center).
			Render("\n\n🚀  Launching BGP Sandbox...\n🌐  Opening browser at http://localhost:3000\n\n")
		return launching
	}

	if m.showingHelp {
		return m.renderHelp()
	}

	// Header with logo and packet
	header := lipgloss.NewStyle().
		Align(lipgloss.Center).
		Render(lipgloss.JoinVertical(lipgloss.Left,
			bgpAsciiText,
			bgpPacketArt,
		))

	// Main configuration section
	var sections []string

	// Network Configuration
	networkSection := sectionHeaderStyle.Render("  🌐 Network Configuration")
	sections = append(sections, networkSection)
	sections = append(sections, m.renderOption(0, "Number of BGP Peers", fmt.Sprintf("%d", m.peerCount), "2-10 peers"))
	sections = append(sections, m.renderCheckbox(1, "Enable eBGP", m.enableEBGP, "External BGP sessions"))
	sections = append(sections, m.renderCheckbox(2, "Enable iBGP", m.enableIBGP, "Internal BGP sessions"))

	// Show note if both eBGP and iBGP selected
	if m.enableEBGP && m.enableIBGP {
		note := lipgloss.NewStyle().
			Foreground(yellow).
			Italic(true).
			Render("    ℹ️  Mixed mode: 2 peers share AS, rest use eBGP")
		sections = append(sections, note)
	}
	sections = append(sections, "")

	// Mystery Mode
	mysterySection := sectionHeaderStyle.Render("  🕵️  Challenge Mode")
	sections = append(sections, mysterySection)
	sections = append(sections, m.renderCheckbox(3, "Where's My Route™ Mode", m.mysterMode, "Random policies for troubleshooting practice"))
	sections = append(sections, "")

	// Advanced Features
	advancedSection := sectionHeaderStyle.Render("  ⚙️  Advanced Features")
	sections = append(sections, advancedSection)
	sections = append(sections, m.renderCheckbox(4, "Graceful Restart", m.gracefulRestart, "RFC 4724"))
	sections = append(sections, m.renderCheckbox(5, "MultiPath (ECMP)", m.multiPath, "Equal-cost multipath"))
	sections = append(sections, "")

	configBox := boxStyle.Render(strings.Join(sections, "\n"))

	// Buttons
	var launchButton, helpButton string
	if m.cursor == 6 {
		launchButton = buttonSelectedStyle.Render("🚀 LAUNCH SANDBOX 🚀")
	} else {
		launchButton = buttonStyle.Render("🚀 Launch Sandbox 🚀")
	}

	if m.cursor == 7 {
		helpButton = buttonSelectedStyle.Render("📚 HOW-TO GUIDE 📚")
	} else {
		helpButton = buttonStyle.Render("📚 How-To Guide 📚")
	}

	buttons := lipgloss.JoinHorizontal(lipgloss.Center,
		launchButton,
		"   ",
		helpButton,
	)

	// Help text
	help := helpStyle.Render(
		"↑/↓ or k/j: navigate  •  ←/→ or h/l or space: toggle  •  enter: select  •  ?: help  •  q/esc: quit",
	)

	// Footer with decoration
	footer := lipgloss.NewStyle().
		Foreground(gray).
		Italic(true).
		Align(lipgloss.Center).
		Render("Powered by GoBGP • Built with Bubble Tea")

	// Combine everything
	return lipgloss.JoinVertical(
		lipgloss.Center,
		header,
		configBox,
		"\n"+lipgloss.NewStyle().Align(lipgloss.Center).Render(buttons),
		"\n"+help,
		footer,
		"\n",
	)
}

func (m model) renderHelp() string {
	title := lipgloss.NewStyle().
		Bold(true).
		Foreground(purple).
		Align(lipgloss.Center).
		Render("📚 BGP Sandbox How-To Guide")

	content := `
  ══════════════════════════════════════════════════════════════════
                          GETTING STARTED
  ══════════════════════════════════════════════════════════════════

  1. Configure topology → 2. Press Enter → 3. Browser opens automatically

  ══════════════════════════════════════════════════════════════════
                         BASIC OPERATIONS
  ══════════════════════════════════════════════════════════════════

  🔹 BGP SESSIONS: Click edges to enable (green) or disable (gray)
  🔹 INJECT ROUTES: Select AS → Config tab → Enter prefix/nexthop
  🔹 APPLY POLICIES: Select AS → Choose type → Set direction → Apply
  🔹 VIEW NLRI: Click ketchup packets on edges to see route details

  ══════════════════════════════════════════════════════════════════
                      WHERE'S MY ROUTE™ MODE
  ══════════════════════════════════════════════════════════════════

  🕵️  Debug challenge with randomized policies and injected routes
  🔍 Troubleshooting: Check route tables, NLRI packets, and policies

  ══════════════════════════════════════════════════════════════════
                         ADVANCED TOPICS
  ══════════════════════════════════════════════════════════════════

  🎯 eBGP vs iBGP: Different AS vs Same AS (Mixed = both)
  🎯 Communities: Route tags in AS:Value format (e.g., 65001:100)
  🎯 AS Path Prepend: Makes paths longer, less preferred
  🎯 Local Preference: Higher = more preferred (iBGP only)

  ══════════════════════════════════════════════════════════════════
                           QUICK TIPS
  ══════════════════════════════════════════════════════════════════

  💡 Routes update in real-time via WebSocket
  💡 Delete policies with the ✕ button in Active Policies
  💡 Use browser F12 dev tools to debug API calls
  💡 Fresh start: make clean && make start
  💡 Check README.md and PROJECT_MANAGEMENT.md for more details

`

	helpContent := lipgloss.NewStyle().
		Foreground(cyan).  // Cyan works on both light and dark backgrounds
		Render(content)

	helpBox := helpBoxStyle.Render(helpContent)

	footer := lipgloss.NewStyle().
		Foreground(yellow).
		Bold(true).
		Align(lipgloss.Center).
		Render("\n\nPress any key to return to the main menu\n\n")

	return lipgloss.JoinVertical(
		lipgloss.Center,
		"\n",
		title,
		helpBox,
		footer,
	)
}

func (m model) renderOption(index int, label, value, description string) string {
	cursor := "  "
	if m.cursor == index {
		cursor = "▶ "
	}

	labelText := labelStyle.Render(label + ":")
	valueText := valueStyle.Render(value)
	descText := lipgloss.NewStyle().
		Foreground(gray).
		Italic(true).
		Render("(" + description + ")")

	line := fmt.Sprintf("%s%-35s %s  %s", cursor, labelText, valueText, descText)

	if m.cursor == index {
		return selectedStyle.Render(line)
	}
	return normalStyle.Render(line)
}

func (m model) renderCheckbox(index int, label string, checked bool, description string) string {
	cursor := "  "
	if m.cursor == index {
		cursor = "▶ "
	}

	labelText := labelStyle.Render(label + ":")

	var checkbox string
	if checked {
		checkbox = lipgloss.NewStyle().
			Foreground(green).
			Bold(true).
			Render("[✓]")
	} else {
		checkbox = lipgloss.NewStyle().
			Foreground(gray).
			Render("[ ]")
	}

	descText := lipgloss.NewStyle().
		Foreground(gray).
		Italic(true).
		Render("(" + description + ")")

	line := fmt.Sprintf("%s%s %-30s  %s", cursor, checkbox, labelText, descText)

	if m.cursor == index {
		return selectedStyle.Render(line)
	}
	return normalStyle.Render(line)
}

func (m model) launchBrowser() tea.Msg {
	// Determine BGP type based on selections
	bgpType := "eBGP"
	if m.enableIBGP && m.enableEBGP {
		bgpType = "mixed"
	} else if m.enableIBGP {
		bgpType = "iBGP"
	}

	// Build URL with configuration parameters
	url := fmt.Sprintf(
		"http://localhost:3000?peers=%d&type=%s&graceful=%t&multipath=%t&mystery=%t",
		m.peerCount,
		bgpType,
		m.gracefulRestart,
		m.multiPath,
		m.mysterMode,
	)

	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", url)
	case "linux":
		cmd = exec.Command("xdg-open", url)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	}

	if cmd != nil {
		_ = cmd.Start()
	}

	return nil
}

func main() {
	p := tea.NewProgram(initialModel(), tea.WithAltScreen())
	if _, err := p.Run(); err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}
}
